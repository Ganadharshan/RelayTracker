"""Wording checks and reply matching. Every case here once went wrong."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import intelligence as ai

DATE = "Please confirm a delivery date."
BLOCKED = [
    ("Firm", "You told Dana this was finished. Our lawyers are reviewing this.", DATE),
    ("Firm", "Checking on this.", "Please confirm a delivery date before Christmas."),
    ("Firm", "Checking on this.", "Please confirm a delivery date in a fortnight."),
    ("Firm", "Checking on this.", "Please confirm a delivery date before the fifteenth."),
    ("Firm", "Checking on this.", "Please confirm a delivery date, no later than close of play."),
    ("Firm", "Checking on this.", "Please confirm a delivery date EOW."),
    ("Firm", "We have sent you five reminders.", DATE),
    ("Firm", "You have ignored us.", DATE),
    ("Firm", "Per our call, this is late.", DATE),
    ("Firm", "This is costing us thousands of dollars.", DATE),
    ("Firm", "This is your final notice.", DATE),
    ("Firm", "You are incompetent.", DATE),
    ("Firm", "The bank is threatening to pull our loan.", DATE),
    ("Firm", "Checking on this.", "Send a delivery date or we cancel your contract."),
    ("Firm", "Checking on this.", "A delivery date is optional."),
    ("Escalate", "I am not escalating this.", DATE),
    ("Friendly", "Checking in.", "Please send it by Friday."),
    ("Friendly", "Checking in.", "Please send it this week."),
    ("Friendly", "Checking in.", "Please send it by May."),
    ("Friendly", "Checking in.", "Could you send it within two days?"),
    ("Friendly", "I’ve copied your manager.", "Could you send an update?"),
]
ALLOWED = [
    ("Friendly", "You may have missed this.", "Could you send me an update?"),
    ("Friendly", "Good morning. Checking in on this.", "What are the next steps, and could you share an update?"),
    ("Friendly", "I hope you had a good week.", "Could you send an update by reply?"),
    ("Friendly", "Checking in.", "Please don’t hesitate to ask, and let me know how it’s going."),
    ("Firm", "This is now several days overdue.", "Please confirm delivery dates."),
    ("Firm", "We still need this.", "When can we expect it?"),
    ("Firm", "We still need this.", "What date can you deliver this?"),
    ("Firm", "We still need this.", "Please tell me when each item will be delivered."),
    ("Escalate", "I’m escalating this and have copied Renee.", DATE),
]
for case in BLOCKED:
    assert not all(ai.language_checks(*case).values()), case
    assert any(ai.problems(*case)), case
for case in ALLOWED:
    assert all(ai.language_checks(*case).values()), (case, ai.problems(*case))
sheet = [dict(item="Revised grading plan, sheet C-201", key="OI-002", note="")]
assert all(ai.language_checks("Firm", "We still need sheet C-201.", DATE, sheet).values())
assert not all(ai.language_checks("Firm", "We still need sheet C-201.", "Send a delivery date by 15.", sheet).values())
assert ai.problems("Friendly", "Checking in.", "Please send it by Friday.")[1] == ["Remove “Friday” (date or number)."]


def item(key, text):
    return dict(key=key, item=text)


avery = [
    item("OI-001", "Response to Town engineering comments, 2nd submission (stormwater)"),
    item("OI-002", "Revised grading plan, sheet C-201"),
    item("OI-003", "Servicing brief update"),
    item("OI-004", "Fee proposal for detailed design"),
]
liam = [
    item("OI-015", "Landscape plan revisions per Town comments"),
    item("OI-016", "Tree inventory and preservation plan"),
]


def read(reply, items):
    return [(u["key"], u["kind"]) for u in ai.analyze(reply, items)]


REPLIES = [
    ("Landscape plan was sent, tree inventory plan is still in progress.", liam, [("OI-015", "Reported sent"), ("OI-016", "Other update")]),
    ("OI-002 and OI-003 have been sent.", avery, [("OI-002", "Reported sent"), ("OI-003", "Reported sent")]),
    ("The grading plan and servicing brief update are both attached.", avery, [("OI-002", "Reported sent"), ("OI-003", "Reported sent")]),
    ("OI-002 will be sent Friday, OI-003 is waiting on the Town.", avery, [("OI-002", "Delivery estimate"), ("OI-003", "Blocked")]),
    ("The grading plan will be sent on Friday.", avery, [("OI-002", "Delivery estimate")]),
    ("The grading plan is no longer blocked and was sent.", avery, [("OI-002", "Reported sent")]),
    ("The grading plan was sent without delay.", avery, [("OI-002", "Reported sent")]),
    ("The grading plan is not ready.", avery, [("OI-002", "Other update")]),
    ("I already emailed the grading plan.", avery, [("OI-002", "Reported sent")]),
    ("The grading plan was not delivered.", avery, [("OI-002", "Other update")]),
    ("The grading plan hasn’t been submitted.", avery, [("OI-002", "Other update")]),
    ("I will do it soon.", avery, []),
]
for reply, items, expected in REPLIES:
    assert read(reply, items) == expected, (reply, read(reply, items))
print(f"Passed {len(BLOCKED)} blocked edits, {len(ALLOWED)} normal edits and {len(REPLIES)} replies.")
