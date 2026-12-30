"""Workbook rules, drafts and the manager's decisions. Nothing here is stored."""

import json
import os
from urllib.parse import urlsplit
import re
from collections import defaultdict
from copy import deepcopy
from datetime import date, datetime, timedelta
from functools import lru_cache
from io import BytesIO
from zipfile import BadZipFile, ZipFile

import openpyxl
from openpyxl.utils import get_column_letter

from . import intelligence as ai
from .intelligence import nice, plural
from .writer import compose, quick_edits


def day(x):
    if isinstance(x, datetime):
        return x.date()
    if isinstance(x, date):
        return x
    try:
        return date.fromisoformat(str(x).strip())
    except ValueError:
        return None


NAMES = [
    "Days between reminders",
    "Reminders before escalation",
    "Heads-up window (days)",
]


def valid(address):
    return isinstance(address, str) and bool(
        re.fullmatch(r"[^@\s]+@[^@\s]+\.example", address)
    )


def has_text(value):
    return isinstance(value, str) and bool(value.strip())


def reason(stage, count, gap, threshold, elapsed, resume, late):
    if stage == "Review":
        return "Excluded from reminders until the source data is corrected."
    if stage in ("Upcoming", "Later"):
        if late == 0:
            return "Due today."
        return "Due tomorrow." if late == -1 else f"Due in {-late} days."
    if stage == "Friendly":
        return "Past due with no previous reminder."
    if stage == "Wait":
        if elapsed == 0:
            return f"Last reminder was today. Next one from {nice(resume)}."
        if elapsed == 1:
            return f"Last reminder was yesterday. Next one from {nice(resume)}."
        return f"Last reminder was {elapsed} days ago. Next one from {nice(resume)}."
    outcome = (
        f"Escalation threshold of {threshold} reached."
        if stage == "Escalate"
        else "Request a delivery date."
    )
    unit = "day" if elapsed == 1 else "days"
    return f"{count} sent, {elapsed} {unit} since the last reminder. {outcome}"


REGISTER = (
    "Item ID", "Project", "Item", "Type", "Owed by", "Organisation", "Party type",
    "Email", "Requested by", "Date requested", "Date due", "Status", "Date received",
    "Reminders sent", "Last reminder", "Priority", "Blocking", "Notes",
)
CONTACTS = (
    "Name", "Organisation", "Party type", "Email", "Escalation contact",
    "Escalation email",
)


def columns(sheet, expected):
    """Find each column by its heading, so a moved column is never misread."""
    found = {}
    for cell in sheet[1]:
        if has_text(cell.value):
            found.setdefault(cell.value.strip().lower(), cell.column)
    missing = [name for name in expected if name.lower() not in found]
    if missing:
        raise ValueError(f"{sheet.title} is missing: {', '.join(missing)}.")
    return {name: found[name.lower()] for name in expected}


def repair(issues, row_number, contact_number, where, who):
    """Refer the reviewer to the original cells. Never guess missing data."""
    cell = lambda name: f"Register {get_column_letter(where[name])}{row_number}"
    line = f" {contact_number}" if contact_number else ""
    person = lambda name: f"Contacts {get_column_letter(who[name])}{contact_number or ''}"
    instructions = {
        "Missing item ID": f"Add an ID in {cell('Item ID')}.",
        "Duplicate item ID": f"Give this row its own ID in {cell('Item ID')}.",
        "Status not recognised": f"Use Open, Received or Cancelled in {cell('Status')}.",
        "Missing due date": f"Add the due date in {cell('Date due')}.",
        "Unreadable due date": f"Enter {cell('Date due')} as a date.",
        "Missing request date": f"Check the request date in {cell('Date requested')}.",
        "Due before requested": f"Compare the dates in {cell('Date requested')} and {cell('Date due')}.",
        "Missing or invalid email": f"Add the address in {cell('Email')} and {person('Email')}.",
        "Contact mismatch": f"Check the name, organisation and email against Contacts{line and ' row' + line}.",
        "Ambiguous contact": "This name is in Contacts more than once. Keep one.",
        "Incomplete request": f"Check project, item, recipient and requester in Register row {row_number}.",
        "Check reminder history": f"Check {cell('Reminders sent')} and {cell('Last reminder')}.",
        "Open with receipt date": f"Compare {cell('Status')} with {cell('Date received')}.",
        "Missing escalation contact": f"Add a name and email in {person('Escalation contact')} and {person('Escalation email')}.",
        "Escalation contact is the requester": f"Choose someone else in {person('Escalation contact')}.",
        "Missing blocking detail": f"Say what the item is holding up in {cell('Blocking')}.",
    }
    return " ".join(instructions[issue] for issue in issues)


def rule_values(sheet):
    """Read the four settings and name the exact cell if one is unusable."""
    cells = {
        row[0].value.strip(): row[1]
        for row in sheet.iter_rows()
        if has_text(row[0].value)
    }
    for name in ("Today", *NAMES):
        if name not in cells:
            raise ValueError(f"Settings has no row called {name}.")
    today = day(cells["Today"].value)
    if not today:
        raise ValueError(f"Settings {cells['Today'].coordinate} needs a date for Today.")
    numbers = []
    for name, least in zip(NAMES, (1, 1, 0)):
        value = cells[name].value
        try:
            number = float(value)
        except (TypeError, ValueError):
            number = -1
        if isinstance(value, bool) or not number.is_integer() or number < least:
            raise ValueError(
                f"Settings {cells[name].coordinate} needs a whole number for {name}."
            )
        numbers.append(int(number))
    return cells, today, numbers


def change_rules(sheet, options):
    """Update the values and the sentences that repeat them on the Settings tab."""
    cells, _, (gap, threshold, _) = rule_values(sheet)
    for name, value in options.items():
        cells[name].value = value
    new_gap = options.get(NAMES[0], gap)
    new_threshold = options.get(NAMES[1], threshold)
    for name in ("Reminder 2", "Escalate", "Wait"):
        if name not in cells:
            continue
        note = sheet.cell(cells[name].row, 3)
        if not has_text(note.value):
            continue
        text = re.sub(rf"\b{gap}(?= (?:or more )?days ago)", str(new_gap), note.value)
        text = re.sub(
            rf"\b{threshold}(?= or more reminders)", str(new_threshold), text
        )
        if name == "Reminder 2" and new_threshold > 2 and new_threshold != threshold:
            text = text.replace("1 reminder sent", f"1 to {new_threshold - 1} reminders sent")
        note.value = text


def letter(d):
    """Assemble one email. Only lead and ask come from a writer or an edit."""
    parts = [f"Hi {d['name'].split()[0]},", d["lead"], *d["lines"], d["ask"]]
    if d.get("extra"):
        parts.append(d["extra"])
    if d["copying"]:
        parts.append(d["copying"])
    return "\n\n".join(parts) + "\n\nThanks,\n" + " and ".join(d["owners"])


def process(raw, received=(), export=False, options=None, notes=None, sent=()):
    try:
        with ZipFile(BytesIO(raw)) as archive:
            if sum(f.file_size for f in archive.infolist()) > 20000000:
                raise ValueError("This workbook is too large.")
    except BadZipFile:
        raise ValueError("Choose an .xlsx workbook.") from None
    book = openpyxl.load_workbook(BytesIO(raw))
    for name in ("Register", "Contacts", "Settings"):
        if name not in book.sheetnames:
            raise ValueError(f"The workbook has no {name} tab.")
    if options:
        change_rules(book["Settings"], options)
    notes_by_key = notes or {}
    _, today, (gap, threshold, window) = rule_values(book["Settings"])
    people = book["Contacts"]
    who = columns(people, CONTACTS)
    contacts = {}
    ambiguous = set()
    for idx in range(2, people.max_row + 1):
        contact_row = [people.cell(idx, who[c]).value for c in CONTACTS]
        if not any(contact_row):
            continue
        if contact_row[0] in contacts:
            ambiguous.add(contact_row[0])
        contacts[contact_row[0]] = (idx, contact_row)
    sheet = book["Register"]
    where = columns(sheet, REGISTER)
    rows = []
    arrived = []
    closed = []
    groups = defaultdict(list)
    seen = set()
    for n in range(2, sheet.max_row + 1):
        r = [sheet.cell(n, where[c]).value for c in REGISTER]
        if not any(r):
            continue
        (
            key,
            project,
            item,
            kind,
            name,
            org,
            party,
            email,
            owner,
            asked,
            due,
            status,
            got,
            count,
            last,
            priority,
            block,
            notes,
        ) = r
        issues = []
        key = "" if key is None else str(key).strip()
        if not key or key in seen:
            issues.append("Duplicate item ID" if key else "Missing item ID")
            key = f"Row {n}"
        seen.add(key)
        if key in notes_by_key:
            notes = "\n".join(
                [*([str(notes)] if notes else []), *notes_by_key.get(key, [])]
            )
            sheet.cell(n, where["Notes"]).value = notes
        state_word = str(status or "").strip().lower()
        if state_word in ("received", "cancelled", "canceled") or key in received:
            closed.append(dict(key=key, item=item, name=name, project=project,
                               status="Cancelled" if state_word.startswith("cancel") else "Received",
                               date=str(day(got) or "") if state_word != "open" else str(today)))
        if state_word in ("received", "cancelled", "canceled"):
            continue
        if state_word != "open":
            issues.append("Status not recognised")
        if key in received:
            sheet.cell(n, where["Status"]).value = "Received"
            sheet.cell(n, where["Date received"]).value = today
            arrived.append(dict(key=key, item=item, name=name))
            continue
        if key in sent and type(count) in (int, type(None)):
            # The manager recorded this reminder as sent on the workbook's date.
            count, last = (count or 0) + 1, today
            sheet.cell(n, where["Reminders sent"]).value = count
            cell = sheet.cell(n, where["Last reminder"])
            cell.value = today
            cell.number_format = sheet.cell(n, where["Date due"]).number_format
        original_last, original_due = last, due
        due, asked, last = map(day, (due, asked, last))
        late = (today - due).days if due else None
        elapsed = (today - last).days if last else None
        contact_number, contact = contacts.get(name, (None, None))
        if not due:
            issues.append(
                "Unreadable due date" if original_due else "Missing due date"
            )
        if not asked:
            issues.append("Missing request date")
        if due and asked and due < asked:
            issues.append("Due before requested")
        if not valid(email):
            issues.append("Missing or invalid email")
        elif name in ambiguous:
            issues.append("Ambiguous contact")
        elif not contact or contact[3] != email or contact[1] != org:
            issues.append("Contact mismatch")
        if not all(map(has_text, (project, item, name, owner))):
            issues.append("Incomplete request")
        if (
            type(count) is not int
            or count < 0
            or bool(count) != bool(last)
            or (original_last is not None and not last)
            or (last and asked and last < asked)
            or (last and last > today)
        ):
            issues.append("Check reminder history")
        if got:
            issues.append("Open with receipt date")
        stage = "Review"
        copy = ""
        resume = ""
        if not issues:
            if late <= 0:
                stage = "Upcoming" if -late <= window else "Later"
            elif last and elapsed < gap:
                stage = "Wait"
                resume = str(last + timedelta(days=gap))
            elif count >= threshold:
                stage = "Escalate"
                if has_text(contact[4]) and valid(contact[5]) and contact[5] != email:
                    copy = contact[5]
                else:
                    issues.append("Missing escalation contact")
                if copy and contact[4] == owner:
                    copy = ""
                    issues.append("Escalation contact is the requester")
                if not has_text(block):
                    issues.append("Missing blocking detail")
            else:
                stage = "Firm" if count else "Friendly"
        row = dict(
            reason=reason(stage, count, gap, threshold, elapsed, resume, late),
            fix=repair(issues, n, contact_number, where, who),
            registerRow=n,
            contactRow=contact_number,
            copyName=contact[4] if copy else "",
            note=str(notes or ""),
            key=key,
            project=project,
            item=item,
            name=name,
            owner=owner,
            due=str(due or ""),
            late=late,
            count=count,
            last=str(last or ""),
            priority=priority,
            block=block or "",
            stage=stage,
            issues=issues,
            resume=resume,
            email=email,
            copy=copy,
            internal=party == "Internal",
            asked=str(asked or ""),
        )
        rows.append(row)
        if stage in ("Friendly", "Firm", "Escalate"):
            groups[name].append(row)
    if export:
        out = BytesIO()
        book.save(out)
        return out.getvalue()
    drafts = []
    for name, items in groups.items():
        items.sort(key=lambda i: ("Escalate Firm Friendly".index(i["stage"]), i["due"]))
        first = items[0]
        stage = first["stage"]
        owners = list(dict.fromkeys(i["owner"] for i in items))
        lead, ask = compose(
            stage, first["internal"], len(items) > 1, all(i["block"] for i in items)
        )
        if len(owners) > 1:
            lead = lead.replace("I’m ", "We’re ")
            ask = ask.replace("send me", "send us").replace("tell me", "tell us")
        lines = []
        for i in items:
            line = f"• {i['project']}: {i['item']}\n  Due {nice(i['due'])}, {plural(i['late'], 'day')} ago. "
            line += (
                f"{plural(i['count'], 'reminder')} sent so far."
                if i["count"]
                else "This is the first reminder."
            )
            if i["block"]:
                line += f"\n  Holding up: {i['block']}"
            if len(owners) > 1:
                line += f"\n  Requested by: {i['owner']}"
            lines.append(line)
        # The names in a copy line come from Contacts, never from the writer.
        copying = (
            f"{'We' if len(owners) > 1 else 'I'}’ve copied {first['copyName']}."
            if first["copy"]
            else ""
        )
        subject = (
            {
                "Friendly": "Checking in",
                "Firm": "Delivery date needed",
                "Escalate": "Escalation",
            }[stage]
            + ": "
            + ", ".join(dict.fromkeys(i["project"] for i in items))
        )
        drafts.append(
            dict(
                name=name,
                stage=stage,
                owners=owners,
                email=first["email"],
                copy=first["copy"],
                copyName=first["copyName"],
                fix=" ".join(dict.fromkeys(i["fix"] for i in items if i["fix"])),
                lead=lead,
                ask=ask,
                lines=lines,
                subject=subject,
                standardSubject=subject,
                extra="",
                quick=quick_edits(stage, len(items) > 1, len(owners) > 1),
                copying=copying,
                keys=[i["key"] for i in items],
                hold=any(i["issues"] for i in items),
            )
        )
        drafts[-1]["body"] = letter(drafts[-1])
    return dict(
        today=str(today),
        gap=gap,
        threshold=threshold,
        window=window,
        total=len(seen),
        rows=rows,
        received=arrived,
        closed=closed,
        drafts=drafts,
    )


AHEAD = 14


def look_ahead(data):
    """Play the rules forward, assuming each reminder goes out when due and nobody replies."""
    today = date.fromisoformat(data["today"])
    items = {
        r["key"]: dict(r, last=day(r["last"]), due=day(r["due"]))
        for r in data["rows"]
        if r["stage"] != "Review"
    }
    fixed = {
        r["key"]: "Review"
        for r in data["rows"]
        if r["stage"] == "Review" and r["due"]
    }
    days = []
    for n in range(AHEAD + 1):
        now = today + timedelta(days=n)
        stages = dict(fixed)
        people, escalated = set(), set()
        for key, r in items.items():
            if r["due"] >= now:
                continue
            if r["last"] and (now - r["last"]).days < data["gap"]:
                stages[key] = "Wait"
                continue
            stages[key] = (
                "Escalate"
                if r["count"] >= data["threshold"]
                else "Firm" if r["count"] else "Friendly"
            )
            people.add(r["name"])
            if stages[key] == "Escalate":
                escalated.add(r["name"])
            r["count"] += 1
            r["last"] = now
        days.append(
            dict(
                date=str(now),
                stages=stages,
                emails=len(people),
                escalations=len(escalated),
            )
        )
    return days


def empty():
    return dict(version=0, sent=[], received=[], notes={}, history=[], reviews={}, options={})


def restore(saved):
    """Accept progress saved by the browser only if it has the expected shape."""
    text = lambda *values: all(isinstance(v, str) and len(v) < 8000 for v in values)
    state = empty()
    try:
        state["version"] = max(0, int(saved["version"]))
        state["received"] = [k for k in saved["received"] if text(k)]
        state["sent"] = [
            dict(name=s["name"], keys=list(s["keys"]))
            for s in saved.get("sent", [])
            if text(s["name"], *s["keys"])
        ]
        state["notes"] = {
            k: [n for n in v if text(n)] for k, v in saved["notes"].items()
        }
        state["history"] = [
            dict(time=h["time"], message=h["message"])
            for h in saved["history"][:300]
            if text(h["time"], h["message"])
        ]
        for name, r in saved["reviews"].items():
            if r["status"] in ("Draft", "Approved", "Skipped") and text(
                r["lead"], r["ask"], r["source"], r.get("subject", ""), r.get("extra", ""), *r["keys"]
            ):
                state["reviews"][name] = {
                    k: r[k]
                    for k in ("lead", "ask", "status", "keys", "source", "subject", "extra")
                    if k in r
                }
        for k, v in saved["options"].items():
            if k in NAMES and type(v) is int and 0 <= v <= 365:
                state["options"][k] = v
    except (KeyError, TypeError, ValueError, AttributeError):
        return empty()
    return state


@lru_cache(maxsize=2)
def calculated(raw, changes):
    received, options, notes, sent = json.loads(changes)
    return process(raw, received, False, options, notes, sent)


def sent_keys(state):
    return sorted({k for s in state["sent"] for k in s["keys"]})


def current(raw, state):
    changes = json.dumps(
        [state["received"], state["options"], state["notes"], sent_keys(state)],
        sort_keys=True,
    )
    return deepcopy(calculated(raw, changes))


def present(data, state):
    for d in data["drafts"]:
        draft = state["reviews"].get(d["name"], {})
        if draft.get("keys") == d["keys"]:
            d.update(draft)
        d.setdefault("status", "Draft")
        d.setdefault("source", "Built-in writer")
        rows = [r for r in data["rows"] if r["key"] in d["keys"]]
        d["checks"] = ai.verify(d, rows, data, d["lead"], d["ask"])
        if d["status"] == "Approved" and (d["hold"] or not all(d["checks"].values())):
            d["status"] = "Draft"
        d["tips"] = ai.advice(d, rows, d["lead"], d["ask"])
        d["body"] = letter(d)
    return dict(
        data,
        ahead=look_ahead(data),
        sent=state["sent"],
        version=state["version"],
        history=state["history"],
        cloud=ai.enabled(),
        microsoft=bool(os.getenv("RELAY_MICROSOFT_CLIENT_ID")) and not ai.hosted(),
        customEndpoint=urlsplit(os.getenv("RELAY_CHAT_ENDPOINT","")).hostname if not ai.hosted() else "",
        custom=bool(state["options"]),
    )


def apply(raw, state, p):
    data = current(raw, state)
    action = p["action"]
    name = p.get("name")
    rows = [r for r in data["rows"] if r["name"] == name]

    def log(message):
        state["history"].insert(
            0,
            dict(
                time=datetime.now().astimezone().isoformat(timespec="minutes"),
                message=message,
            ),
        )

    if action in ("settings", "defaults"):
        prior = data["gap"], data["threshold"]
    if action == "settings":
        values = [int(p[k]) for k in ("gap", "threshold", "window")]
        if any(x > 365 or x < least for x, least in zip(values, (1, 1, 0))):
            raise ValueError("Use whole numbers up to 365. Only the heads-up window can be 0.")
        state["options"] = dict(zip(NAMES, values))
    elif action == "defaults":
        state["options"] = {}
    if action in ("settings", "defaults"):
        updated = current(raw, state)
        rebuilt = prior != (updated["gap"], updated["threshold"])
        if rebuilt:
            state["reviews"].clear()
        log(f"Rules updated · {updated['gap']} days between reminders, escalate after {updated['threshold']}, "
            f"heads-up window {updated['window']} days." + (" Drafts rebuilt." if rebuilt else " Drafts kept."))
    elif action == "receive":
        r = next((i for i in data["rows"] if i["key"] == p["key"]), None)
        if not r:
            raise ValueError("This item is already off the open list.")
        state["received"].append(r["key"])
        if any(r["key"] in d["keys"] for d in data["drafts"]):
            state["reviews"].pop(r["name"], None)
        log(f"Received · {r['key']} · {r['item']} · {data['today']}")
    elif action == "unreceive":
        r = next((i for i in data["received"] if i["key"] == p["key"]), None)
        if not r:
            raise ValueError("This item is not marked received here.")
        state["received"].remove(r["key"])
        state["reviews"].pop(r["name"], None)
        log(f"Receipt undone · {r['key']} · {r['item']}")
    elif action == "unsend":
        entry = next((s for s in state["sent"] if s["name"] == name), None)
        if not entry:
            raise ValueError("This email is not marked as sent.")
        state["sent"].remove(entry)
        log(f"Sent mark removed · {name}")
    elif action == "restart":
        state.update(dict(empty(), version=state["version"]))
        log("Started over from the original workbook")
    elif action in ("analyze", "note"):
        reply = p["reply"].strip()
        if not reply or len(reply) > 6000:
            raise ValueError("Enter a reply up to 6,000 characters.")
        if action == "analyze":
            return dict(updates=ai.analyze(reply, rows))
        selected = p["selected"]
        if not selected:
            raise ValueError("Choose at least one suggestion.")
        for update in selected:
            if not ai.supported(update, reply, rows):
                raise ValueError("Match the reply again before saving.")
            key = update["key"]
            if not key:
                raise ValueError("Missing item")
            note = f"{data['today']} · {update['kind']} · {update['quote']}"
            existing = state["notes"].setdefault(key, [])
            if note not in existing:
                existing.append(note)
                log(f"Reply note · {name} · {key} · {update['kind']}")
        noted = {u["key"] for u in selected}
        if any(d["name"] == name and noted & set(d["keys"]) for d in data["drafts"]):
            state["reviews"].pop(name, None)
    else:
        d = next((d for d in data["drafts"] if d["name"] == name), None)
        if not d or action not in ("reset", "check", "approve", "skip", "edit", "send"):
            raise ValueError("This draft is no longer due.")
        rows = [r for r in rows if r["key"] in d["keys"]]
        d["status_before"] = state["reviews"].get(name, {}).get("status", "Draft")
        saved = state["reviews"].get(name, {})
        if saved.get("keys") == d["keys"]:
            d.update({k: saved[k] for k in ("subject", "extra") if saved.get(k)})
        if action == "send":
            if saved.get("status") != "Approved" or saved.get("keys") != d["keys"]:
                raise ValueError("Approve this email first.")
            state["sent"] = [s for s in state["sent"] if s["name"] != name]
            state["sent"].append(dict(name=name, keys=d["keys"]))
            log(f"Marked as sent · {name} · {', '.join(d['keys'])}")
        elif action == "reset":
            state["reviews"].pop(name, None)
            log(f"Original wording restored · {name}")
        else:
            lead, ask = p["lead"].strip(), p["ask"].strip()
            for field, limit in (("subject", 150), ("extra", 400)):
                if field in p:
                    d[field] = " ".join(str(p[field]).split())
                    if len(d[field]) > limit:
                        raise ValueError(f"Keep the {'note' if field == 'extra' else field} under {limit} characters.")
            d["subject"] = d["subject"] or d["standardSubject"]
            checks = ai.verify(d, rows, data, lead, ask)
            if action == "check":
                return dict(checks=checks, tips=ai.advice(d, rows, lead, ask))
            if action == "approve" and (
                not all(checks.values()) or d["hold"]
            ):
                raise ValueError(
                    " ".join(ai.advice(d, rows, lead, ask))
                    or d["fix"]
                    or "The email no longer matches the workbook. Open it again."
                )
            status = {
                "approve": "Approved",
                "skip": "Skipped",
                "edit": "Draft",
            }[action]
            if status == "Approved" and not p.get("confirmed"):
                raise ValueError("Confirm the wording first.")
            state["reviews"][name] = dict(
                lead=lead,
                ask=ask,
                status=status,
                keys=d["keys"],
                subject=d["subject"],
                extra=d["extra"],
                source=p.get("source", "Edited"),
            )
            before = d["status_before"]
            word = "Reopened" if action == "edit" and before != "Draft" else (
                "Saved wording" if action == "edit" else status
            )
            log(
                f"{word} · {name} · {', '.join(d['keys'])} · {state['reviews'][name]['source']}"
            )
    state["version"] += 1


def handle(p):
    """Run one request. The browser sends the workbook and its saved progress."""
    import base64
    import binascii

    try:
        raw = base64.b64decode(p["file"], validate=True)
    except (KeyError, TypeError, binascii.Error):
        raise ValueError("Open the workbook again.") from None
    state = restore(p.get("state"))
    op = p.get("op")
    if op == "export":
        return process(
            raw, state["received"], True, state["options"], state["notes"], sent_keys(state)
        )
    if op == "previewRules":
        apply(raw, state, dict(p, action="settings"))
        return present(current(raw, state), state)
    if op == "model":
        from . import models

        if p.get("task") == "login":
            return models.microsoft_login()
        if p.get("task") == "disconnect":
            with models._guard:
                models._sessions.pop(p.get("session"), None)
            return {"ok": True}
        view = current(raw, state)
        if p.get("config", {}).get("provider") == "nano" and p.get("name"):
            # Batch rewrites must start from the saved version, including prior model edits.
            saved = state["reviews"].get(p["name"], {})
            for draft in view["drafts"]:
                if draft["name"] == p["name"] and draft["keys"] == saved.get("keys"):
                    draft.update(saved)
        return models.preview(p, view)
    if op == "action":
        response = apply(raw, state, p)
        if response is not None:
            return response
    elif op != "load":
        raise ValueError("Unknown request.")
    return dict(view=present(current(raw, state), state), state=state)
