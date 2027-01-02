import json
from pathlib import Path
import tempfile
import threading
import time
import unittest

from inference_runner import InferenceRunner, InferenceUnavailable, available_kib


class RunnerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.worker = Path(self.temp.name) / "worker.py"

    def runner(self, **kw):
        return InferenceRunner(worker=self.worker, memory_reader=lambda: 4 * 1024 * 1024, **kw)

    def test_child_result_and_release(self):
        self.worker.write_text("import json,sys,os\np=json.load(sys.stdin)\nprint(json.dumps({'horizon':p['horizon'],'token_present':'TIMESFM_API_TOKEN' in os.environ}))\n")
        runner = self.runner()
        self.assertEqual(runner.run({"horizon": 2}), {"horizon": 2, "token_present": False})
        self.assertFalse(runner.busy())
        self.assertEqual(runner.run({"horizon": 3})["horizon"], 3)

    def test_low_memory_fails_without_starting_child(self):
        runner = InferenceRunner(worker=self.worker, memory_reader=lambda: 1024)
        with self.assertRaisesRegex(InferenceUnavailable, "memory"):
            runner.run({})
        self.assertFalse(runner.busy())

    def test_unknown_memory_fails_closed(self):
        runner = InferenceRunner(worker=self.worker, memory_reader=lambda: None)
        with self.assertRaises(InferenceUnavailable):
            runner.run({})

    def test_timeout_and_busy(self):
        self.worker.write_text("import time\ntime.sleep(10)\n")
        runner = self.runner(timeout_seconds=0.25)
        errors = []
        def start():
            try:
                runner.run({})
            except InferenceUnavailable as exc:
                errors.append(str(exc))
        thread = threading.Thread(target=start)
        thread.start()
        deadline = time.monotonic() + 1
        while not runner.busy() and time.monotonic() < deadline:
            time.sleep(0.005)
        with self.assertRaisesRegex(InferenceUnavailable, "in progress"):
            runner.run({})
        thread.join(3)
        self.assertFalse(thread.is_alive())
        self.assertFalse(runner.busy())
        self.assertEqual(errors, ["forecast timed out"])

    def test_parse_memory(self):
        p = Path(self.temp.name) / "meminfo"
        p.write_text("MemTotal: 8000000 kB\nMemAvailable: 3145728 kB\n")
        self.assertEqual(available_kib(p), 3145728)
        self.assertIsNone(available_kib(p.with_name("missing")))


if __name__ == "__main__":
    unittest.main()
