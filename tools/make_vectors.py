"""Writes tests/vectors.json: what the Python library (the reference) produces for a set of inputs.

Run from the UhrRing repository:  .venv\\Scripts\\python.exe C:\\VENV\\uhrring-mobile\\tools\\make_vectors.py
"""
import sys
from datetime import datetime
from pathlib import Path

import json

from uhrring import protocol
from uhrring.settings import normalise_token

OUT = Path(__file__).resolve().parent.parent / "tests" / "vectors.json"

boards = [
    ([("S1", 600, 0, False)], "Graz Hbf"),
    ([("REX7", 615, 3, False), ("S1", 620, 0, True), ("RJX 65", 1500, 12, False)], "Graz Straßgang Bahnhst"),
    ([("S1", 1, 0, False), ("S2", 2, -2, False), ("S3", 3, 0, False), ("S4", 4, 0, False), ("S5", 5, 0, False)], "x" * 60),
]
weather = {"temp": 3.5, "code": 61, "hi": 5, "lo": -1, "rain": 80, "tcode": 3, "thi": 6, "tlo": 0}
texts = ["Straßgang Hbf", "Übergang \"quoted\" \\ back", "Zürich é è ô", "plain", "x" * 40]
tokens = ["0123-4567-89AB", " 0123456789ab ", "0123-4567-89ab", "  ", "not a token", "0123-4567-89a"]


def token(text):
    try:
        return {"in": text, "out": normalise_token(text)}
    except ValueError:
        return {"in": text, "error": True}


vectors = {
    "board": [{"rows": rows, "station": station, "line": protocol.board_set_line(rows, station)} for rows, station in boards],
    "weather": {"values": weather, "line": protocol.weather_set_line(weather)},
    "time": [
        {"t": [2026, 12, 4, 7, 5, 9], "manual": manual, "line": protocol.time_set_line(datetime(2026, 12, 4, 7, 5, 9), manual)}
        for manual in (False, True)
    ],
    "setting": [{"key": k, "value": v, "line": protocol.setting_set_line(k, v)}
                for k, v in (("manual_brightness", 80), ("auto_dim", False), ("weather_city", "Graz"), ("epd_screen", "trains"))],
    "plain": [{"in": t, "limit": 24, "out": protocol.plain_ascii(t, 24)} for t in texts],
    "idn": protocol.parse_idn("IDN UhrRing,ESP32-C3,fw=0.2.1,id=ABCDEF,display=epd"),
    "tokens": [token(t) for t in tokens],
}
OUT.write_text(json.dumps(vectors, indent=1, ensure_ascii=True), encoding="utf-8")
print("wrote", OUT, file=sys.stderr)
