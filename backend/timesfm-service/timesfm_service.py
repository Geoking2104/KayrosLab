"""Isolated TimesFM 2.5 inference service for KayrosLab.

The Node backend is the only intended caller. The service never makes a
governance decision: every response is explicitly marked as a simulation.
"""

from __future__ import annotations

import logging
import math
import os
import secrets
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from inference_runner import InferenceRunner, InferenceUnavailable

MODEL_ID = os.getenv("TIMESFM_MODEL_ID", "google/timesfm-2.5-200m-pytorch")
MAX_CONTEXT = min(16_384, max(32, int(os.getenv("TIMESFM_MAX_CONTEXT", "1024"))))
MAX_HORIZON = min(1_000, max(1, int(os.getenv("TIMESFM_MAX_HORIZON", "256"))))
MAX_BATCH = min(128, max(1, int(os.getenv("TIMESFM_MAX_BATCH", "32"))))
API_TOKEN = os.getenv("TIMESFM_API_TOKEN", "")
QUANTILES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]

if MAX_CONTEXT + MAX_HORIZON > 16_384:
    raise RuntimeError("TIMESFM_MAX_CONTEXT + TIMESFM_MAX_HORIZON must not exceed 16384")

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("kayros.timesfm")


# Retain a lightweight HTTP process; only a bounded child imports PyTorch.
runner = InferenceRunner(
    min_available_mib=max(3072, int(os.getenv("TIMESFM_MIN_AVAILABLE_MIB", "3072"))),
    timeout_seconds=min(45, max(5, int(os.getenv("TIMESFM_INFERENCE_TIMEOUT_SECONDS", "25")))),
)

app = FastAPI(
    title="KayrosLab TimesFM Forecast Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
)


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    inputs: list[list[float]] = Field(min_length=1, max_length=MAX_BATCH)
    horizon: int = Field(default=12, ge=1, le=MAX_HORIZON)

    @field_validator("inputs")
    @classmethod
    def validate_inputs(cls, value: list[list[float]]):
        total = 0
        for series in value:
            if len(series) < 3 or len(series) > MAX_CONTEXT:
                raise ValueError(f"each series must contain 3..{MAX_CONTEXT} values")
            if not all(math.isfinite(item) for item in series):
                raise ValueError("series values must be finite")
            total += len(series)
        if total > MAX_BATCH * MAX_CONTEXT:
            raise ValueError("request is too large")
        return value


def require_token(authorization: Annotated[str | None, Header()] = None):
    if not API_TOKEN:
        return
    expected = f"Bearer {API_TOKEN}"
    if authorization is None or not secrets.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_ID,
        "model_loaded": False,  # no persistent in-process model
        "model_mode": "on-demand",
        "forecast_busy": runner.busy(),
        "forecast_admissible": runner.has_headroom() and not runner.busy(),
        "max_context": MAX_CONTEXT,
        "max_horizon": MAX_HORIZON,
        "max_batch": MAX_BATCH,
    }


@app.post("/forecast", dependencies=[Depends(require_token)])
def forecast(request: ForecastRequest):
    if len(request.inputs) * request.horizon > 8192:
        raise HTTPException(status_code=422, detail="forecast output budget exceeded")
    try:
        return runner.run(request.model_dump())
    except InferenceUnavailable:
        logger.warning("TimesFM forecast unavailable (worker busy, memory, model cache or timeout)")
        raise HTTPException(status_code=503, detail="forecast unavailable; retry when capacity permits") from None
