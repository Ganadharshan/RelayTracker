"""Reply notes, receipts, rule changes and export. Takes the workbook path."""

import sys
from io import BytesIO
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import core

raw = Path(sys.argv[1]).read_bytes()
s = core.empty()


def run(action, **kwargs):
    return core.apply(raw, s, dict(action=action, name="Avery Stone", **kwargs))


reply = "The grading plan will be ready Thursday. The stormwater response is still awaiting municipal feedback."
found = run("analyze", reply=reply)["updates"]
assert [u["key"] for u in found] == ["OI-002", "OI-001"]
run("note", reply=reply, selected=found[:1])
assert len(s["notes"]) == 1 and not s["received"]
for bad in (dict(found[0], quote="made up"), dict(found[0], key="OI-003"), dict(found[0], kind="Received")):
    try:
        run("note", reply=reply, selected=[bad])
    except ValueError:
        pass
    else:
        raise AssertionError(bad)
run("receive", key="OI-001")
run("settings", gap=10, threshold=2, window=3)
book = openpyxl.load_workbook(
    BytesIO(core.process(raw, s["received"], True, s["options"], s["notes"]))
)
assert book["Settings"]["B3"].value == 10
assert "10 or more days ago" in book["Settings"]["C7"].value
assert book["Register"]["L2"].value == "Received"
assert "Thursday" in book["Register"]["R3"].value
print("Passed reply notes, receipts, rule changes and export.")
