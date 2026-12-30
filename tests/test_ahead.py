"""Editing options, Mark as sent and Look ahead. Takes the workbook path."""

import sys
from io import BytesIO
from itertools import product
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import core, intelligence, writer

raw = Path(sys.argv[1]).read_bytes()
state = core.empty()
do = lambda **p: core.apply(raw, state, p)
view = lambda: core.present(core.current(raw, state), state)
draft = lambda name: next((d for d in view()["drafts"] if d["name"] == name), None)

for stage, many, we in product(writer.STAGES, (False, True), (False, True)):
    for name, (lead, ask) in writer.quick_edits(stage, many, we).items():
        assert all(intelligence.language_checks(stage, lead, ask).values()), (stage, name, intelligence.problems(stage, lead, ask))

# A subject and a personal note go through the same checks and into the email.
d = draft("Daniel Cho")
wording = dict(name="Daniel Cho", lead=d["lead"], ask=d["ask"])
for bad in (dict(extra="Our lawyers are watching."), dict(extra="Send it by Friday."), dict(subject="Final notice")):
    assert not all(do(action="check", **wording, **bad)["checks"].values()), bad
do(action="approve", **wording, subject="Unit areas for Elm", extra="Happy to talk it through by phone.", confirmed=True)
d = draft("Daniel Cho")
assert d["status"] == "Approved" and d["subject"] == "Unit areas for Elm"
assert "Happy to talk it through by phone." in d["body"]

# Only an approved email can be marked as sent. It then waits.
try:
    do(action="send", name="Sofia Marchetti")
except ValueError:
    pass
else:
    raise AssertionError("Sent without approval")
do(action="send", name="Daniel Cho")
assert not draft("Daniel Cho")
row = next(r for r in view()["rows"] if r["key"] == "OI-009")
assert (row["stage"], row["count"], row["last"], row["resume"]) == ("Wait", 1, "2026-12-29", "2027-01-05")
out = core.handle(dict(op="export", file=__import__("base64").b64encode(raw).decode(), state=state))
sheet = openpyxl.load_workbook(BytesIO(out))["Register"]
assert sheet["N10"].value == 1 and str(sheet["O10"].value)[:10] == "2026-12-29"
assert core.restore(state) == state
again = core.process(out)
assert next(r for r in again["rows"] if r["key"] == "OI-009")["stage"] == "Wait"
do(action="unsend", name="Daniel Cho")
assert draft("Daniel Cho")

# Look ahead agrees with the rules when the workbook is moved to that date by hand.
data = core.process(raw)
ahead = core.look_ahead(data)
assert len(ahead) == 15 and ahead[0]["date"] == "2026-12-29"
for r in data["rows"]:
    if (r["late"] or 0) > 0:
        assert ahead[0]["stages"][r["key"]] == r["stage"]
assert ahead[0]["emails"] == 13 and ahead[0]["escalations"] == 4
sent = [k for d in data["drafts"] for k in d["keys"]]
book = openpyxl.load_workbook(BytesIO(core.process(raw, [], True, None, None, sent)))
book["Settings"]["B2"] = "2026-12-30"
moved = BytesIO()
book.save(moved)
tomorrow = {r["key"]: r["stage"] for r in core.process(moved.getvalue())["rows"] if (r["late"] or 0) > 0}
assert tomorrow == ahead[1]["stages"] | {k: v for k, v in tomorrow.items() if v == "Review"}, (tomorrow, ahead[1])
week = ahead[7]["stages"]
assert week["OI-009"] == "Firm" and week["OI-002"] == "Escalate"
print("Passed quick edits, subject, notes, sent reminders and look ahead.")
for a in ahead:
    print(a["date"], a["emails"], a["escalations"], len(a["stages"]))
