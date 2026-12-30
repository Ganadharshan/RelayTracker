"""Run with python tests/test_relay.py "path to the original workbook"."""

import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import sys
from collections import Counter
from io import BytesIO
import openpyxl
from engine import writer
from engine.core import day, nice, process

raw = Path(sys.argv[1]).read_bytes()
d = process(raw)
rows = {r["key"]: r for r in d["rows"]}
drafts = {i["name"]: i for i in d["drafts"]}
assert len(rows) == 34 and d["total"] == 42
assert sum(i["late"] is not None and i["late"] > 0 for i in rows.values()) == 24
assert Counter(i["stage"] for i in rows.values()) == dict(
    Friendly=7, Firm=7, Escalate=4, Wait=4, Upcoming=4, Later=5, Review=3
)
assert len(drafts) == len(d["drafts"]) == 13
assert sum(len(i["keys"]) for i in drafts.values()) == 18
assert {i["name"] for i in drafts.values() if i["hold"]} == {
    "Wesley Tan",
    "Omar Haddad",
}
avery = drafts["Avery Stone"]
assert (
    avery["stage"] == "Escalate"
    and len(avery["keys"]) == 4
    and len(avery["owners"]) == 2
)
assert avery["copy"] == "renee.okafor@corvane.example"
assert "Proposal for test pit program" not in drafts["Tomas Lindqvist"]["body"]
assert rows["OI-006"]["resume"] == "2027-01-03"
assert rows["OI-008"]["late"] == 0 and rows["OI-008"]["stage"] == "Upcoming"
assert rows["OI-020"]["late"] is None and rows["OI-032"]["issues"] == [
    "Due before requested"
]
assert "Felix Arsenault" not in drafts
assert rows["OI-021"]["stage"] == "Firm"
for draft in drafts.values():
    for k in draft["keys"]:
        assert all(
            text in draft["body"]
            for text in (rows[k]["project"], rows[k]["item"], nice(rows[k]["due"]), rows[k]["block"])
        )
out = process(raw, ["OI-001"], True)
after = process(out)
new = next(i for i in after["drafts"] if i["name"] == "Avery Stone")
assert new["stage"] == "Firm" and not new["copy"] and len(new["keys"]) == 3
book = openpyxl.load_workbook(BytesIO(out))
assert str(day(book["Register"]["M2"].value)) == "2026-12-29"
assert book["Register"]["L2"].value == "Received" and book["Register"]["N2"].value == 2
book["Settings"]["B3"] = 10
buf = BytesIO()
book.save(buf)
assert (
    next(i for i in process(buf.getvalue())["rows"] if i["key"] == "OI-021")["stage"]
    == "Wait"
)
assert all(row[-1] for row in writer.held_out_results())
print(
    "Passed workbook rules, drafts, model, receipt export, reimport and 10-day setting."
)
