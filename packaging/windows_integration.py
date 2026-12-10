"""Per-user Windows startup registration and Chrome shortcut creation."""

import os
import subprocess
import sys
import winreg

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_NAME = "PrintLabel"


def _startup_command():
    return subprocess.list2cmdline([sys.executable, "--background"])


def is_autostart_enabled():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            command, _ = winreg.QueryValueEx(key, APP_NAME)
    except FileNotFoundError:
        return False
    return command == _startup_command()


def set_autostart(enabled):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if enabled:
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, _startup_command())
        else:
            try:
                winreg.DeleteValue(key, APP_NAME)
            except FileNotFoundError:
                pass


def create_chrome_shortcut(url):
    script = r"""
    $ErrorActionPreference = 'Stop'
    $paths = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
    )
    $chrome = foreach ($path in $paths) {
        if (Test-Path $path) { (Get-Item $path).GetValue('') }
    }
    $chrome = $chrome | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
    if (!$chrome) { throw 'Google Chrome hittades inte.' }
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut((Join-Path $desktop 'Print Label.lnk'))
    $shortcut.TargetPath = $chrome
    $shortcut.Arguments = $env:PRINT_LABEL_SHORTCUT_URL
    $shortcut.Description = 'Print Label'
    $shortcut.Save()
    """
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        env=dict(os.environ, PRINT_LABEL_SHORTCUT_URL=url),
        capture_output=True, text=True, errors="replace", timeout=15,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        raise OSError(result.stderr.strip() or "Det gick inte att skapa Chrome-genvägen.")
