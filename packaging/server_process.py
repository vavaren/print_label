"""Own the lifecycle of the bundled Node server child process."""

import os
import subprocess
import sys
from pathlib import Path


class ServerProcess:
    def __init__(self, resources, environment_file, log_file):
        self.resources = resources
        self.environment_file = environment_file
        self.log_file = log_file
        self.process = None
        self.log = None

    @property
    def is_running(self):
        return self.process is not None and self.process.poll() is None

    def start(self):
        if self.is_running:
            return
        environment = os.environ.copy()
        environment["PRINT_LABEL_ENV_FILE"] = str(self.environment_file)
        creation_flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        self.log = self.log_file.open("a", encoding="utf-8", buffering=1)
        self.process = subprocess.Popen(
            [str(self.resources / _node_name()), str(self.resources / "server.js")],
            cwd=self.resources,
            env=environment,
            stdout=self.log,
            stderr=subprocess.STDOUT,
            creationflags=creation_flags,
        )

    def stop(self):
        if not self.is_running:
            self._close_log()
            return
        self.process.terminate()
        try:
            self.process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait(timeout=3)
        finally:
            self.process = None
            self._close_log()

    def _close_log(self):
        if self.log is not None:
            self.log.close()
            self.log = None


def _node_name():
    return "node.exe" if sys.platform == "win32" else "node"
