"""Per-user Windows startup registration and Chrome shortcut creation."""

import os
import subprocess
import sys
import winreg

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_NAME = "PrintLabel"
CHROME_SHORTCUT_NAME = "Print Label (Chrome).lnk"


def _startup_command(argument="--autostart"):
    return subprocess.list2cmdline([sys.executable, argument])


def is_autostart_enabled():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            command, _ = winreg.QueryValueEx(key, APP_NAME)
    except FileNotFoundError:
        return False
    return command in (_startup_command(), _startup_command("--background"))


def set_autostart(enabled):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if enabled:
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, _startup_command())
        else:
            try:
                winreg.DeleteValue(key, APP_NAME)
            except FileNotFoundError:
                pass


def find_print_label_listener(resources, host, port, *, stop_identity=""):
    """Return PID and start time for a matching bundled Node listener."""
    script = r"""
    $ErrorActionPreference = 'Stop'
    $hostName = $env:PRINT_LABEL_LISTEN_HOST
    if ($hostName -eq '0.0.0.0') { $hostName = '127.0.0.1' }
    $addresses = @([Net.Dns]::GetHostAddresses($hostName) | ForEach-Object { "$_" }) + @('0.0.0.0', '::')
    $listeners = Get-NetTCPConnection -State Listen |
        Where-Object { $_.LocalPort -eq [int]$env:PRINT_LABEL_LISTEN_PORT -and $addresses -contains $_.LocalAddress }
    foreach ($listener in $listeners) {
        $processId = $listener.OwningProcess
        $details = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
        if ($details.ExecutablePath -ne $env:PRINT_LABEL_NODE) { continue }
        $command = $details.CommandLine
        if (@($command -split '"') -notcontains $env:PRINT_LABEL_SCRIPT -and
            !$command.EndsWith(' ' + $env:PRINT_LABEL_SCRIPT, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $process = Get-Process -Id $processId
        $identity = "$processId/$($process.StartTime.ToFileTimeUtc())"
        if ($env:PRINT_LABEL_STOP_IDENTITY) {
            if ($identity -ne $env:PRINT_LABEL_STOP_IDENTITY) { continue }
            $process.Kill()
            if (!$process.WaitForExit(5000)) { throw 'Servern stannade inte inom fem sekunder.' }
        }
        $identity
        break
    }
    """
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        env=dict(os.environ, PRINT_LABEL_LISTEN_HOST=host, PRINT_LABEL_LISTEN_PORT=str(port),
                 PRINT_LABEL_NODE=str(resources / "node.exe"), PRINT_LABEL_SCRIPT=str(resources / "server.js"),
                 PRINT_LABEL_STOP_IDENTITY=stop_identity),
        capture_output=True, text=True, errors="replace", timeout=12,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        raise OSError(result.stderr.strip() or "Det gick inte att kontrollera serverprocessen.")
    return result.stdout.strip()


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
    $shortcut = $shell.CreateShortcut((Join-Path $desktop $env:PRINT_LABEL_SHORTCUT_NAME))
    $shortcut.TargetPath = $chrome
    $shortcut.Arguments = $env:PRINT_LABEL_SHORTCUT_URL
    $shortcut.Description = 'Print Label'
    $shortcut.Save()
    """
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        env=dict(
            os.environ,
            PRINT_LABEL_SHORTCUT_URL=url,
            PRINT_LABEL_SHORTCUT_NAME=CHROME_SHORTCUT_NAME,
        ),
        capture_output=True, text=True, errors="replace", timeout=15,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        raise OSError(result.stderr.strip() or "Det gick inte att skapa Chrome-genvägen.")
