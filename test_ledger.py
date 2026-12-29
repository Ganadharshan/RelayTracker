"""Test the encrypted workbook without touching user data."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import secrets

from ledger import run, summarize


def test():
    password = secrets.token_urlsafe(24)
    row = dict(
        key="TEST-1",
        name="Example One",
        project="Example",
        item="=1+1",
        start="2026-01-01",
        due="2026-01-11",
        actual="2026-01-13",
    )
    data = {"completed": [row]}

    def go(action, version=None, **kwargs):
        return run(
            dict(
                {"action": action, "password": password, "version": version}, **kwargs
            ),
            data,
        )

    def reject(*args, **kwargs):
        try:
            go(*args, **kwargs)
        except ValueError:
            return
        raise AssertionError("Should reject")

    with TemporaryDirectory() as folder:
        path = Path(folder) / "Example.xlsx"
        with patch.dict(os.environ, RELAY_LEDGER=str(path)):
            reject("create", password="short")
            v = go("create")["version"]
            assert path.read_bytes().startswith(bytes.fromhex("d0cf11e0"))
            reject("unlock", password="wrong")
            reject("create")
            a = go("import", v)
            assert a["summary"][0]["score"] == 90
            assert a == go("import", a["version"])
            reject("demo", v)
            updated = go(
                "save",
                a["version"],
                record=dict(row, confirmed="2026-01-14", kind="Delivery"),
            )
            assert updated["summary"][0]["averageConfirmed"] == -1
            b = go("demo", updated["version"])
            assert len(b["records"]) == 16 and b == go("unlock")
            assert b == go("demo", b["version"])
            assert b == go("import", b["version"])
            assert b == go("unlock")
            reject(
                "save",
                b["version"],
                record=dict(row, kind="Payment", actual="2025-01-01"),
            )
            c = go("save", b["version"], record=dict(row, kind="Payment", actual=""))
            assert len(c["summary"]) == 5
            assert (
                next(
                    r
                    for r in c["summary"]
                    if r["name"] == row["name"] and r["kind"] == "Payment"
                )["score"]
                is None
            )
            assert row["name"].encode() not in path.read_bytes()
    many = [
        dict(row, kind="Payment", key=str(i), actual=f"2026-01-{i:02}")
        for i in range(1, 22)
    ]
    assert (
        summarize(many)[0]["count"] == 20 and summarize(many)[0]["averageDays"] == 10.5
    )
    print(
        "Encrypted Excel round trip, integrity, import, updates, conflicts and scoring passed."
    )


if __name__ == "__main__":
    test()
