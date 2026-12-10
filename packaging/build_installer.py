"""Build the frozen desktop app and package it with Velopack."""

import argparse
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from verify_windows_update import verify_windows_update

ROOT = Path(__file__).resolve().parents[1]


def build(version, vpk, output, node_binary, test_update):
    is_macos = sys.platform == "darwin" and platform.machine() == "arm64"
    if sys.platform != "win32" and not is_macos:
        raise SystemExit("Bygg på Windows x64 eller macOS med Apple Silicon.")
    if is_macos and not node_binary:
        raise SystemExit("Ange --node med sökvägen till den officiella macOS-binären från nodejs.org.")
    runtime = "osx-arm64" if is_macos else "win-x64"
    node_name = "node" if is_macos else "node.exe"
    vpk = shutil.which(vpk) or str(Path(vpk).resolve())
    npm = shutil.which("npm")
    node = node_binary or shutil.which("node")
    if not npm or not node:
        raise SystemExit("Node.js och npm måste vara installerade.")
    subprocess.run([npm, "ci"], cwd=ROOT, check=True)
    with tempfile.TemporaryDirectory(prefix="print-label-build-") as temporary:
        work = Path(temporary)
        staged = work / "app"
        _stage_application(staged, Path(node).resolve(), node_name)
        subprocess.run([npm, "run", "build", "--", "--outDir", str(staged / "public")], cwd=ROOT, check=True)
        dist = work / "dist"
        bundle_options = ["--osx-bundle-identifier", "se.printlabel.desktop"] if is_macos else []
        subprocess.run([
            sys.executable, "-m", "PyInstaller", "--noconfirm", "--onedir", "--windowed",
            "--name", "PrintLabel", "--paths", str(ROOT / "packaging"),
            "--add-data", f"{staged}{os.pathsep}app", "--distpath", str(dist),
            "--workpath", str(work / "pyinstaller"), "--specpath", str(work),
            *bundle_options, str(ROOT / "packaging" / "entry.py"),
        ], cwd=ROOT, check=True)
        subprocess.run([
            vpk, "pack", "--packId", "PrintLabel", "--packTitle", "Print Label",
            "--packVersion", version, "--packDir", str(dist / ("PrintLabel.app" if is_macos else "PrintLabel")),
            "--mainExe", "PrintLabel" if is_macos else "PrintLabel.exe", "--runtime", runtime, "--channel", runtime,
            "--outputDir", str(output),
        ], check=True)
        if test_update and not is_macos:
            verify_windows_update(vpk, dist / "PrintLabel", output, work, version)


def _stage_application(destination, node, node_name):
    destination.mkdir()
    shutil.copy2(node, destination / node_name)
    for name in ("package.json", "server.js", "labels", "scripts", "node_modules"):
        source = ROOT / name
        target = destination / name
        shutil.copytree(source, target, ignore=shutil.ignore_patterns(".DS_Store", ".bin")) if source.is_dir() else shutil.copy2(source, target)
    public = destination / "public"
    public.mkdir()
    shutil.copy2(ROOT / "public" / "Visma-artiklar-03012025.xlsx", public)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("--vpk", default="vpk")
    parser.add_argument("--node", type=Path)
    parser.add_argument("--test-update", action="store_true")
    parser.add_argument("--output", type=Path, default=ROOT / "installers")
    options = parser.parse_args()
    if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", options.version):
        parser.error("Ange version som MAJOR.MINOR.PATCH, till exempel 0.1.0.")
    build(options.version, options.vpk, options.output.resolve(), options.node, options.test_update)


if __name__ == "__main__":
    main()
