"""Lightweight, Linux-only subprocess lifecycle for optional model inference."""
from __future__ import annotations

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading

MAX_OUTPUT_BYTES = 8 * 1024 * 1024


class InferenceUnavailable(RuntimeError):
    """No model result is available. Never synthesize a replacement forecast."""


def available_kib(meminfo=Path("/proc/meminfo")) -> int | None:
    try:
        for line in meminfo.read_text().splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1])
    except (OSError, ValueError, IndexError):
        pass
    return None


class InferenceRunner:
    def __init__(self, *, worker=None, min_available_mib=3072, timeout_seconds=25, memory_reader=available_kib):
        self.worker = Path(worker or Path(__file__).with_name("forecast_worker.py"))
        self.min_available_mib = min_available_mib
        self.timeout_seconds = timeout_seconds
        self.memory_reader = memory_reader
        self.lock = threading.Lock()

    def has_headroom(self):
        value = self.memory_reader()
        return value is not None and value >= self.min_available_mib * 1024

    def busy(self):
        return self.lock.locked()

    def run(self, payload):
        if not self.lock.acquire(blocking=False):
            raise InferenceUnavailable("another forecast is in progress")
        try:
            if not self.has_headroom():
                raise InferenceUnavailable("insufficient host memory for model startup")
            # Inference uses only the existing model cache. Never forward the HTTP token.
            env = dict(os.environ)
            env.pop("TIMESFM_API_TOKEN", None)
            env["HF_HUB_OFFLINE"] = "1"
            env["TRANSFORMERS_OFFLINE"] = "1"
            proc = subprocess.Popen(
                [sys.executable, str(self.worker)],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, env=env, start_new_session=True,
            )
            try:
                output, _ = proc.communicate(
                    json.dumps(payload, allow_nan=False).encode(), timeout=self.timeout_seconds
                )
                if proc.returncode != 0 or len(output) > MAX_OUTPUT_BYTES:
                    raise InferenceUnavailable("inference failed or exceeded result budget")
                result = json.loads(output)
                if not isinstance(result, dict):
                    raise InferenceUnavailable("invalid inference result")
                return result
            except subprocess.TimeoutExpired as exc:
                raise InferenceUnavailable("forecast timed out") from exc
            except (OSError, ValueError, TypeError) as exc:
                raise InferenceUnavailable("inference result unavailable") from exc
            finally:
                # The child has its own process group. Reap any compiler descendants too.
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.communicate()
        except OSError as exc:
            raise InferenceUnavailable("inference worker unavailable") from exc
        finally:
            self.lock.release()
