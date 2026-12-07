"""One-shot heavy worker. Parent enforces memory admission and wall-clock limit."""
import json
import logging
import os
import sys
from contextlib import redirect_stdout

MODEL_ID = os.getenv("TIMESFM_MODEL_ID", "google/timesfm-2.5-200m-pytorch")
MAX_CONTEXT = min(16_384, max(32, int(os.getenv("TIMESFM_MAX_CONTEXT", "1024"))))
MAX_HORIZON = min(1_000, max(1, int(os.getenv("TIMESFM_MAX_HORIZON", "256"))))
QUANTILES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
logger = logging.getLogger("kayros.timesfm.worker")


def main():
    request = json.load(sys.stdin)
    # Keep model and library chatter off the result channel.
    with redirect_stdout(sys.stderr):
        import numpy as np
        import timesfm
        import torch
        torch.set_float32_matmul_precision("high")
        torch.set_num_threads(max(1, int(os.getenv("TIMESFM_TORCH_THREADS", "2"))))
        model = timesfm.TimesFM_2p5_200M_torch.from_pretrained(MODEL_ID)
        model.compile(timesfm.ForecastConfig(
            max_context=MAX_CONTEXT, max_horizon=MAX_HORIZON, normalize_inputs=True,
            use_continuous_quantile_head=True, force_flip_invariance=True,
            infer_is_positive=True, fix_quantile_crossing=True,
        ))
        inputs = [np.asarray(series[-MAX_CONTEXT:], dtype=np.float32) for series in request["inputs"]]
        with torch.inference_mode():
            point, raw_quantiles = model.forecast(horizon=request["horizon"], inputs=inputs)
        quantile_forecast = raw_quantiles[:, :, 1:]
        result = {
            "point_forecast": point.tolist(),
            "quantile_forecast": quantile_forecast.tolist(),
            "quantiles": QUANTILES,
            "model_id": MODEL_ID,
            "simulated": True,
            "provenance": (
                f"{MODEL_ID} | timesfm=2.0.2 | context={MAX_CONTEXT} "
                f"| horizon={request['horizon']}"
            ),
        }
    sys.stdout.write(json.dumps(result, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
