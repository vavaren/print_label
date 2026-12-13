"""PyInstaller and Velopack entry point."""

import sys
from pathlib import Path

import velopack

velopack.App().run()

from desktop import launch, verify_update


if __name__ == "__main__":
    resources = Path(sys._MEIPASS) / "app"
    if sys.argv[1:2] == ["--verify-update"]:
        verify_update(resources, Path(sys.argv[2]), Path(sys.argv[3]))
    elif sys.argv[1:2] == ["--verify-installed-version"]:
        manager = velopack.UpdateManager(sys.argv[3])
        Path(sys.argv[2]).write_text(str(manager.get_current_version()), encoding="utf-8")
    else:
        launch(resources, autostart=sys.platform == "win32"
               and sys.argv[1:2] in (["--background"], ["--autostart"]))
