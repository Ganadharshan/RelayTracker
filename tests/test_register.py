"""Check real local drafts against an independently read, original Project 1 workbook.

Run python tests/test_register.py "path/to/Project 1 sample data.xlsx".
No live model, mail delivery, database or workbook edits are involved.
"""

import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collections import Counter, defaultdict
from io import BytesIO

from openpyxl import load_workbook

from engine import core as app


def audit(raw):
    book = load_workbook(BytesIO(raw), data_only=True)
    settings = {k: v for k, v, _ in book["Settings"].values}
    date = settings["Today"].date()
    gap = settings["Days between reminders"]
    threshold = settings["Reminders before escalation"]
    contacts = {row[0]: row for row in book["Contacts"].values}
    records = list(book["Register"].values)
    rows = [dict(zip(records[0], row)) for row in records[1:]]
    by_person = defaultdict(list)
    expected_overdue = set()
    excluded = set()
    for row in rows:
        due = row["Date due"]
        if row["Status"] != "Open" or not due or due.date() >= date:
            continue
        key = row["Item ID"]
        expected_overdue.add(key)
        if not row["Email"] or due < row["Date requested"]:
            excluded.add(key)
            continue
        last = row["Last reminder"]
        if last and (date - last.date()).days < gap:
            excluded.add(key)
            continue
        by_person[row["Owed by"]].append(row)

    data = app.process(raw)
    actual = {row["key"] for row in data["rows"] if (row["late"] or 0) > 0}
    assert expected_overdue == actual
    assert len(by_person) == len(data["drafts"])
    drafted = Counter(key for d in data["drafts"] for key in d["keys"])
    assert set(drafted) == expected_overdue - excluded
    assert all(n == 1 for n in drafted.values())
    assert {d["name"] for d in data["drafts"]} == set(by_person)

    stages = Counter()
    holds = []
    for draft in data["drafts"]:
        person = draft["name"]
        source = by_person[person]
        contact = contacts[person]
        count = max(item["Reminders sent"] for item in source)
        stage = (
            "Friendly" if count == 0 else "Firm" if count < threshold else "Escalate"
        )
        assert draft["stage"] == stage
        stages[stage] += 1
        assert draft["email"] == contact[3]
        assert set(draft["owners"]) == {r["Requested by"] for r in source}
        assert set(draft["keys"]) == {r["Item ID"] for r in source}
        assert len(draft["lines"]) == len(source)
        for r in source:
            item = r["Item ID"]
            line = draft["lines"][draft["keys"].index(item)]
            assert r["Project"] in line and r["Item"] in line
            assert app.nice(r["Date due"].date()) in line
            assert not r["Blocking"] or r["Blocking"] in line
            assert len(draft["owners"]) == 1 or r["Requested by"] in line
            assert draft["body"].count(line) == 1
        copy = contact[5] if stage == "Escalate" else None
        assert draft["copy"] == (copy or "")
        assert draft["copyName"] == (contact[4] if copy else "")
        assert draft["hold"] == (stage == "Escalate" and not copy)
        request = dict(
            action="approve", name=person, lead=draft["lead"], ask=draft["ask"],
            confirmed=True,
        )
        state = app.empty()
        if draft["hold"]:
            assert "Contacts" in draft["fix"]
            try:
                app.apply(raw, state, request)
            except ValueError:
                assert not state["reviews"]
            else:
                raise AssertionError("Approved an escalation without a verified copy")
            holds.append(person)
        else:
            app.apply(raw, state, request)
            assert state["reviews"][person]["status"] == "Approved"
            assert not state["received"]
            assert not state["notes"]

    assert len(actual) == 24 and len(drafted) == 18 and len(by_person) == 13
    assert set(holds) == {"Omar Haddad", "Wesley Tan"}
    print(f"{len(actual)} overdue and {len(excluded)} excluded from drafting.")
    print(f"{len(drafted)} source items verified in {len(by_person)} unique drafts.")
    print("Draft counts by highest stage", dict(stages))
    print(f"{len(by_person)-len(holds)} approvals accepted and {len(holds)} missing-copy approvals blocked.")
    print("All checks used the original workbook. No email was sent.")


if __name__ == "__main__":
    audit(Path(sys.argv[1]).read_bytes())
