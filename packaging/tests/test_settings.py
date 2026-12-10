import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from settings import DEFAULT_SETTINGS, parse_host, parse_port, read_settings, write_settings


class SettingsTest(unittest.TestCase):
    def test_round_trip_preserves_spaces_and_backslashes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / ".env"
            settings = dict(DEFAULT_SETTINGS)
            settings["DYMO_PRINTER_SMALL"] = 'Etikett "Liten"'
            settings["PRODUCT_LIST_PATH"] = r"C:\Produktlistor\artiklar.xlsx"
            write_settings(path, settings)
            self.assertEqual(read_settings(path), settings)

    def test_host_rejects_protocol(self):
        with self.assertRaises(ValueError):
            parse_host("http://localhost")

    def test_port_rejects_out_of_range_value(self):
        with self.assertRaises(ValueError):
            parse_port("65536")
