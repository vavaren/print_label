"""Locate mutable data outside the Velopack-managed installation directory."""

import os
import sys
from pathlib import Path


def data_directory():
    if sys.platform == "win32":
        return Path(os.environ["LOCALAPPDATA"]) / "PrintLabel"
    return Path.home() / "Library" / "Application Support" / "PrintLabel"
