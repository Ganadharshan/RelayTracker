"""Realistic mistakes in the workbook must be flagged, never lost or guessed."""

import sys
from io import BytesIO
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import core

raw = Path(sys.argv[1]).read_bytes()


def changed(edit):
    book = openpyxl.load_workbook(BytesIO(raw))
    edit(book)
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def put(sheet, cell, value):
    return lambda book: book[sheet].__setitem__(cell, value)


def load(edit):
    data = core.process(changed(edit))
    return data, sum((r["late"] or 0) > 0 for r in data["rows"])


def fails(edit, words):
    try:
        load(edit)
    except ValueError as error:
        assert words in str(error), error
    else:
        raise AssertionError(words)


for status in ("open", "Open ", "OPEN"):
    data, late = load(put("Register", "L2", status))
    assert late == 24 and not data["rows"][0]["issues"]
for status in ("In progress", "Overdue", None):
    data, late = load(put("Register", "L2", status))
    assert late == 24 and data["rows"][0]["issues"] == ["Status not recognised"]
assert load(lambda b: b["Register"].insert_cols(3))[1] == 24


def swap(book):
    for row in book["Register"].iter_rows(min_col=10, max_col=11):
        row[0].value, row[1].value = row[1].value, row[0].value


assert load(swap)[1] == 24
fails(put("Register", "K1", "When"), "Register is missing: Date due")
data, late = load(put("Register", "A3", "OI-001"))
assert late == 24 and data["rows"][1]["issues"] == ["Duplicate item ID"]
data, late = load(put("Register", "A2", None))
assert late == 24 and data["rows"][0]["issues"] == ["Missing item ID"]
assert load(put("Register", "K2", "2026-12-07 "))[1] == 24
assert load(put("Register", "K2", "12/07/2026"))[0]["rows"][0]["issues"] == ["Unreadable due date"]
fails(put("Settings", "B3", None), "Settings B3")
fails(put("Settings", "B3", "7 days"), "Settings B3")
fails(put("Settings", "B3", 7.9), "Settings B3")
fails(lambda b: b.remove(b["Contacts"]), "no Contacts tab")
assert load(put("Settings", "A3", "Days between reminders "))[0]["gap"] == 7

# Changing 7 days to 10 works in the app, in the export and after reopening it.
state = core.empty()
core.apply(raw, state, dict(action="settings", gap=10, threshold=2, window=0))
view = core.present(core.current(raw, state), state)
assert len(view["drafts"]) == 9 and view["window"] == 0
out = core.process(raw, [], True, state["options"], {})
again = core.process(out)
assert again["gap"] == 10 and len(again["drafts"]) == 9
rules = {r[0]: r[2] for r in openpyxl.load_workbook(BytesIO(out))["Settings"].values}
assert "10 or more days ago" in rules["Reminder 2"] and "less than 10 days" in rules["Wait"]
assert "2 or more reminders" in rules["Escalate"]

# Nobody escalates to the person who is asking.
for d in core.process(raw, options={"Reminders before escalation": 1})["drafts"]:
    assert d["copyName"] not in d["owners"]

# Receipts can be undone, and starting over clears everything.
state = core.empty()
do = lambda **p: core.apply(raw, state, p)
do(action="receive", key="OI-009")
assert [r["key"] for r in core.current(raw, state)["received"]] == ["OI-009"]
do(action="unreceive", key="OI-009")
assert len(core.current(raw, state)["drafts"]) == 13
do(action="receive", key="OI-009")
do(action="restart")
assert dict(state, history=[]) == dict(core.empty(), version=4)
assert core.restore({"received": "nonsense"}) == core.empty()
assert core.restore(state) == state

# A note about a waiting item leaves the approved email alone.
tomas = next(d for d in core.current(raw, state)["drafts"] if d["name"] == "Tomas Lindqvist")
do(action="approve", name=tomas["name"], lead=tomas["lead"], ask=tomas["ask"], confirmed=True)
reply = "OI-006 will be ready soon."
do(action="note", name=tomas["name"], reply=reply, selected=[dict(key="OI-006", quote=reply, kind="Delivery estimate")])
assert state["reviews"]["Tomas Lindqvist"]["status"] == "Approved"
print("Passed workbook mistakes, moved columns, the 10-day change, undo and start over.")
