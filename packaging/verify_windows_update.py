"""Verify an installed Windows build can update through the desktop button."""

import os
import subprocess
import time


def verify_windows_update(vpk, bundle, feed, work, version):
    baseline = work / "baseline"
    installation = work / "installed"
    report = work / "update-report.txt"
    installed_version = work / "installed-version.txt"
    subprocess.run([
        vpk, "pack", "--packId", "PrintLabel", "--packTitle", "Print Label",
        "--packVersion", "0.0.1", "--packDir", str(bundle), "--mainExe", "PrintLabel.exe",
        "--runtime", "win-x64", "--channel", "win-x64", "--outputDir", str(baseline),
    ], check=True)
    subprocess.run([str(next(baseline.glob("*Setup.exe"))), "--silent", "--installto", str(installation)],
                   check=True, timeout=90)
    local_data = work / "app-data"
    settings = local_data / "PrintLabel" / ".env"
    settings.parent.mkdir(parents=True)
    settings.write_text(f'UPDATE_URL="{feed.as_posix()}"\n', encoding="utf-8")
    environment = dict(os.environ, LOCALAPPDATA=str(local_data))
    executable = installation / "current" / "PrintLabel.exe"
    subprocess.run([str(executable), "--verify-update", str(report), str(installed_version)],
                   env=environment, timeout=115)
    result = report.read_text(encoding="utf-8") if report.exists() else "No report from the installed app."
    if result != "Applying from 0.0.1":
        raise RuntimeError(result)
    print("Update button was visible and Velopack found the replacement package.", flush=True)

    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if installed_version.exists() and installed_version.read_text(encoding="utf-8") == version:
            print(f"Velopack installed and restarted Windows version {version}.", flush=True)
            return
        time.sleep(2)
    raise RuntimeError(f"Velopack did not install version {version}.")
