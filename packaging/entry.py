"""PyInstaller and Velopack entry point."""

import sys
from pathlib import Path

import velopack

velopack.App().run()

from desktop import launch
from server_process import ServerProcess
from storage import data_directory


if __name__ == "__main__":
    resources = Path(sys._MEIPASS) / "app"
    if sys.platform == "win32" and "--background" in sys.argv:
        directory = data_directory()
        directory.mkdir(parents=True, exist_ok=True)
        server = ServerProcess(resources, directory / ".env", directory / "server.log")
        server.start()
    else:
        launch(resources)
