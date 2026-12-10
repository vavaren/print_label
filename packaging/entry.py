"""PyInstaller and Velopack entry point."""

import sys
from pathlib import Path

import velopack

velopack.App().run()

from desktop import launch, verify_update
from server_process import ServerProcess
from storage import data_directory


if __name__ == "__main__":
    resources = Path(sys._MEIPASS) / "app"
    if sys.argv[1:2] == ["--verify-update"]:
        verify_update(resources, Path(sys.argv[2]), Path(sys.argv[3]))
    elif sys.argv[1:2] == ["--verify-installed-version"]:
        manager = velopack.UpdateManager(sys.argv[3])
        Path(sys.argv[2]).write_text(str(manager.get_current_version()), encoding="utf-8")
    elif sys.platform == "win32" and "--background" in sys.argv:
        directory = data_directory()
        directory.mkdir(parents=True, exist_ok=True)
        server = ServerProcess(resources, directory / ".env", directory / "server.log")
        server.start()
    else:
        launch(resources)
