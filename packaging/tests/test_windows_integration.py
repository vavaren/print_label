import importlib.util
import subprocess
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch


MODULE_PATH = Path(__file__).resolve().parents[1] / "windows_integration.py"


def load_windows_integration():
    sys.modules.setdefault("winreg", types.ModuleType("winreg"))
    spec = importlib.util.spec_from_file_location("windows_integration", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ChromeShortcutTest(unittest.TestCase):
    def test_chrome_shortcut_uses_a_distinct_desktop_name(self):
        integration = load_windows_integration()
        completed = types.SimpleNamespace(returncode=0, stderr="")

        with patch.object(subprocess, "CREATE_NO_WINDOW", 0, create=True), patch.object(
            integration.subprocess, "run", return_value=completed
        ) as run:
            integration.create_chrome_shortcut("http://localhost:63425")

        environment = run.call_args.kwargs["env"]
        self.assertEqual(environment["PRINT_LABEL_SHORTCUT_NAME"], "Print Label (Chrome).lnk")
        self.assertNotEqual(environment["PRINT_LABEL_SHORTCUT_NAME"], "Print Label.lnk")


if __name__ == "__main__":
    unittest.main()
