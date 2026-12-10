"""Read and atomically write the installed application's environment file."""

import re
from pathlib import Path

SETTING_KEYS = (
    "HOST",
    "PORT",
    "DYMO_ENDPOINT",
    "DYMO_PRINTER_SMALL",
    "DYMO_PRINTER_LARGE",
    "DYMO_ROUTES",
    "PRODUCT_LIST_PATH",
    "UPDATE_URL",
)
DEFAULT_SETTINGS = {
    "HOST": "0.0.0.0",
    "PORT": "63425",
    "DYMO_ENDPOINT": "https://127.0.0.1:41951",
    "DYMO_PRINTER_SMALL": "DYMO Etikett 1",
    "DYMO_PRINTER_LARGE": "DYMO Etikett 2",
    "DYMO_ROUTES": "",
    "PRODUCT_LIST_PATH": "",
    "UPDATE_URL": "",
}


def parse_host(value):
    value = value.strip()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]*", value):
        raise ValueError("Ange en IPv4-adress eller ett värdnamn utan protokoll eller port.")
    return value


def parse_port(value):
    value = value.strip()
    if not value.isascii() or not value.isdecimal() or not 1 <= int(value) <= 65535:
        raise ValueError("Porten måste vara ett heltal mellan 1 och 65535.")
    return str(int(value))


def read_settings(path):
    settings = dict(DEFAULT_SETTINGS)
    if not path.exists():
        return settings
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        if key in SETTING_KEYS:
            settings[key] = value.strip().strip("'") if key == "DYMO_ROUTES" else _unquote(value.strip())
    return settings


def write_settings(path, settings):
    normalized = dict(DEFAULT_SETTINGS)
    normalized.update({key: str(value) for key, value in settings.items() if key in SETTING_KEYS})
    normalized["HOST"] = parse_host(normalized["HOST"])
    normalized["PORT"] = parse_port(normalized["PORT"])
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    routes = normalized.pop("DYMO_ROUTES").replace("'", "\\u0027")
    content = "".join(f"{key}={_quote(value)}\n" for key, value in normalized.items())
    content += f"DYMO_ROUTES='{routes}'\n"
    temporary.write_text(content, encoding="utf-8")
    temporary.replace(path)


def _quote(value):
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _unquote(value):
    if len(value) >= 2 and value[0] == value[-1] == '"':
        return value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    return value
