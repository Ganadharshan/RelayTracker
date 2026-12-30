"""Relay • local follow-up and history workspace."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import date, datetime, timedelta
from pathlib import Path
from io import BytesIO
from collections import defaultdict
from zipfile import ZipFile
import errno, json, re, socket, webbrowser
from writer import compose
import openpyxl


def day(x):
    if isinstance(x, datetime):
        return x.date()
    if isinstance(x, date):
        return x
    try:
        return date.fromisoformat(str(x))
    except ValueError:
        return None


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
        return f"{elapsed} of {gap} days elapsed. Next eligible on {resume}."
    outcome = (
        f"Escalation threshold of {threshold} reached."
        if stage == "Escalate"
        else "Request a delivery date."
    )
    unit = "day" if elapsed == 1 else "days"
    return f"{count} sent, {elapsed} {unit} since the last reminder. {outcome}"


def repair(issues, row_number, contact_number):
    """Refer the reviewer to the original cells. Never guess missing data."""
    register = f"Register row {row_number}"
    contact = f"Contacts row {contact_number}" if contact_number else "Contacts"
    instructions = {
        "Missing due date": f"Add a verified due date in {register}, column K.",
        "Missing request date": f"Check the request date in {register}, column J.",
        "Due before requested": f"Compare request and due dates in {register}, columns J and K.",
        "Missing or invalid email": f"Verify the address in {register}, column H and {contact}, column D.",
        "Contact mismatch": f"Check the name, organisation and email against {contact}.",
        "Ambiguous contact": "Resolve the duplicate name in Contacts.",
        "Incomplete request": f"Check project, item, recipient and requester in {register}.",
        "Check reminder history": f"Check reminder count and date in {register}, columns N and O.",
        "Open with receipt date": f"Reconcile status and receipt in {register}, columns L and M.",
        "Missing escalation contact": f"Verify the escalation name and email in {contact}, columns E and F.",
        "Missing blocking detail": f"Confirm the blocked work in {register}, column Q.",
    }
    return " ".join(instructions[issue] for issue in issues)


def process(raw, received=(), export=False, options=None, notes=None):
    with ZipFile(BytesIO(raw)) as archive:
        if sum(f.file_size for f in archive.infolist()) > 20000000:
            raise ValueError("Workbook too large")
    book = openpyxl.load_workbook(BytesIO(raw))
    if options:
        for row in book["Settings"].iter_rows():
            if row[0].value in options:
                row[1].value = options[row[0].value]
    notes_by_key = notes or {}
    settings = {r[0]: r[1] for r in book["Settings"].values}
    today = day(settings["Today"])
    gap, threshold, window = [
        int(settings[k])
        for k in (
            "Days between reminders",
            "Reminders before escalation",
            "Heads-up window (days)",
        )
    ]
    if not today or min(gap, threshold) < 1 or window < 0:
        raise ValueError("Check Settings")
    contacts = {}
    ambiguous = set()
    for idx, contact_row in enumerate(book["Contacts"].values, 1):
        if idx == 1:
            continue
        if contact_row[0] in contacts:
            ambiguous.add(contact_row[0])
        contacts[contact_row[0]] = (idx, contact_row)
    sheet = book["Register"]
    rows = []
    groups = defaultdict(list)
    seen = set()
    for n, r in enumerate(list(sheet.values)[1:], 2):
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
        ) = r[:18]
        if not key or key in seen:
            raise ValueError("Missing or duplicate item identifier")
        seen.add(key)
        if key in notes_by_key:
            notes_text = "\n".join(filter(None, [notes, *notes_by_key.get(key, [])]))
            sheet.cell(n, 18).value = notes_text
        if status != "Open":
            continue
        if key in received:
            sheet.cell(n, 12).value = "Received"
            sheet.cell(n, 13).value = today
            continue
        issues = []
        original_last = last
        due, asked, last = map(day, (due, asked, last))
        late = (today - due).days if due else None
        elapsed = (today - last).days if last else None
        contact_number, contact = contacts.get(name, (None, None))
        if not due:
            issues.append("Missing due date")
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
                if not has_text(block):
                    issues.append("Missing blocking detail")
            else:
                stage = "Firm" if count else "Friendly"
        row = dict(
            reason=reason(stage, count, gap, threshold, elapsed, resume, late),
            fix=repair(issues, n, contact_number),
            registerRow=n,
            contactRow=contact_number,
            copyName=contact[4] if copy else "",
            note=sheet.cell(n, 18).value or "",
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
            stage, first["internal"], len(items) > 1, any(i["block"] for i in items)
        )
        lines = []
        for i in items:
            line = f"• {i['project']} — {i['item']} (due {i['due']})"
            if i["block"]:
                line += f"\n  Holding up: {i['block']}"
            if len(owners) > 1:
                line += f"\n  Requested by {i['owner']}"
            lines.append(line)
        body = (
            f"Hi {name.split()[0]},\n\n{lead}\n\n"
            + "\n\n".join(lines)
            + f"\n\n{ask}\n\nThanks,\n"
            + " and ".join(owners)
        )
        subject = (
            {
                "Friendly": "Checking in",
                "Firm": "Delivery date requested",
                "Escalate": "Escalation",
            }[stage]
            + " — "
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
                body=body,
                keys=[i["key"] for i in items],
                hold=any(i["issues"] for i in items),
            )
        )
    return dict(
        today=str(today),
        gap=gap,
        threshold=threshold,
        window=window,
        total=len(seen),
        rows=rows,
        drafts=drafts,
    )


import hashlib, sqlite3, os, threading
import intelligence as ai

HOME = Path(os.getenv("RELAY_HOME", str(Path.home() / ".relay")))
LOCK = threading.RLock()
ROOT = Path(__file__).resolve().parent
NAMES = [
    "Days between reminders",
    "Reminders before escalation",
    "Heads-up window (days)",
]


def connect():
    HOME.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(HOME / "work.sqlite")
    db.execute(
        "CREATE TABLE IF NOT EXISTS work(id TEXT PRIMARY KEY, raw BLOB, state TEXT)"
    )
    return db


def empty():
    return dict(version=0, received=[], notes={}, history=[], reviews={}, options={})


from functools import lru_cache
from copy import deepcopy


@lru_cache(maxsize=2)
def calculated(raw, changes):
    received, options, notes = json.loads(changes)
    return process(raw, received, False, options, notes)


def current(raw, state):
    changes = json.dumps(
        [state["received"], state["options"], state["notes"]], sort_keys=True
    )
    return deepcopy(calculated(raw, changes))


def present(data, state, identity):
    data["quality"] = ai.audit_drafts(data)
    for d in data["drafts"]:
        draft = state["reviews"].get(d["name"], {})
        if draft.get("keys") == d["keys"]:
            d.update(draft)
        d.setdefault("status", "Draft")
        d.setdefault("source", "Local model")
        rows = [r for r in data["rows"] if r["key"] in d["keys"]]
        d["checks"] = ai.verify(d, rows, data, d["lead"], d["ask"])
        if d["status"] == "Approved" and (d["hold"] or not all(d["checks"].values())):
            d["status"] = "Draft"
        d["body"] = (
            f"Hi {d['name'].split()[0]},\n\n{d['lead']}\n\n"
            + "\n\n".join(d["lines"])
            + f"\n\n{d['ask']}\n\nThanks,\n"
            + " and ".join(d["owners"])
        )
    return dict(
        data,
        id=identity,
        version=state["version"],
        history=state["history"],
        cloud=ai.enabled(),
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

    if action == "settings":
        values = [int(p[k]) for k in ("gap", "threshold", "window")]
        if any(x > 365 or x < 1 for x in values):
            raise ValueError("Use values between 1 and 365.")
        state["options"] = dict(zip(NAMES, values))
        state["reviews"].clear()
        log(
            f"Rules changed · {values[0]} days between reminders · escalate after {values[1]} · look ahead {values[2]} days. Drafts reset."
        )
    elif action == "defaults":
        state["options"] = {}
        state["reviews"].clear()
        log("Workbook rules restored and drafts reset")
    elif action == "receive":
        r = next(i for i in data["rows"] if i["key"] == p["key"])
        state["received"].append(r["key"])
        if any(r["key"] in d["keys"] for d in data["drafts"]):
            state["reviews"].pop(r["name"], None)
        log(f"Received · {r['key']} · {r['item']} · {data['today']}")
    elif action in ("analyze", "note"):
        reply = p["reply"].strip()
        if not reply or len(reply) > 6000:
            raise ValueError("Enter a reply up to 6,000 characters.")
        if action == "analyze":
            return dict(updates=ai.analyze(reply, rows, p.get("remote", False)))
        selected = p["selected"]
        if not selected:
            raise ValueError("Choose at least one suggestion.")
        for update in selected:
            if update not in ai.analyze(reply, rows, False) and not (
                update["quote"] in reply
                and ai.matches(update["quote"], rows) == update["key"]
                and update["kind"]
                in ["Blocked", "Reported sent", "Other update", "Delivery estimate"]
            ):
                raise ValueError("Review the quoted evidence.")
            key = update["key"]
            if not key:
                raise ValueError("Missing item")
            note = f"{data['today']} · {update['kind']} · {update['quote']}"
            existing = state["notes"].setdefault(key, [])
            if note not in existing:
                existing.append(note)
                log(f"Reply note · {name} · {key} · {update['kind']}")
        state["reviews"].pop(name, None)
    else:
        d = next(d for d in data["drafts"] if d["name"] == name)
        rows = [r for r in rows if r["key"] in d["keys"]]
        if action == "reset":
            state["reviews"].pop(name, None)
            log(f"Local draft restored · {name}")
        else:
            if action == "generate":
                generated = ai.rewrite(d, rows)
                if not isinstance(generated, dict) or not all(
                    isinstance(generated.get(k), str) for k in ("lead", "ask")
                ):
                    raise ValueError("Invalid model output. Draft unchanged.")
                p["lead"], p["ask"] = generated["lead"], generated["ask"]
                p["source"] = "OpenAI"
            lead, ask = p["lead"].strip(), p["ask"].strip()
            checks = ai.verify(d, rows, data, lead, ask)
            if action == "check":
                return dict(checks=checks)
            if action in ("approve", "generate") and (
                not all(checks.values()) or d["hold"]
            ):
                raise ValueError(
                    "Check failed. "
                    + ", ".join(k for k, v in checks.items() if not v)
                    + ". Draft unchanged."
                )
            status = {
                "approve": "Approved",
                "skip": "Skipped",
                "edit": "Draft",
                "generate": "Draft",
            }[action]
            if status == "Approved" and not p.get("confirmed"):
                raise ValueError("Confirm the wording first.")
            state["reviews"][name] = dict(
                lead=lead,
                ask=ask,
                status=status,
                keys=d["keys"],
                source=p.get("source", "Edited"),
            )
            log(
                f"{status} · {name} · {', '.join(d['keys'])} · {state['reviews'][name]['source']}"
            )
    state["version"] += 1


def transact(db, path, body):
    if path == "/load":
        identity = hashlib.sha256(body).hexdigest()
        db.execute(
            "INSERT OR IGNORE INTO work VALUES(?,?,?)",
            (identity, body, json.dumps(empty())),
        )
        p = {}
    else:
        p = json.loads(body)
        identity = p["id"]
    result = db.execute("SELECT raw,state FROM work WHERE id=?", (identity,)).fetchone()
    if not result:
        raise ValueError("Reload the workbook.")
    raw, state = result[0], json.loads(result[1])
    if path != "/load" and state["version"] != p["revision"]:
        raise ValueError("Workbook changed. Reload the original to refresh.")
    if path == "/model":
        import models

        return models.preview(p, current(raw, state))
    if path == "/export":
        return process(raw, state["received"], True, state["options"], state["notes"])
    if path == "/action":
        response = apply(raw, state, p)
        if response is not None:
            return response
        db.execute("UPDATE work SET state=? WHERE id=?", (json.dumps(state), identity))
    return present(current(raw, state), state, identity)


class RelayServer(ThreadingHTTPServer):
    # Windows lets a second listener share a busy port with SO_REUSEADDR.
    # Reserve this instance's address exclusively there instead.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    @property
    def authority(self):
        return f"127.0.0.1:{self.server_port}"


class Handler(BaseHTTPRequestHandler):
    def reply(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        filename = {
            "/": "index.html",
            "/dashboard.js": "dashboard.js",
            "/number-flow.js": "number-flow.js",
            "/ui.js": "ui.js",
            "/studio.js": "studio.js",
            "/design.css": "design.css",
        }.get(self.path.partition("?")[0])
        if not filename:
            return self.send_error(404)
        self.reply(
            (ROOT / filename).read_bytes(),
            (
                "text/html; charset=utf-8"
                if filename.endswith("html")
                else (
                    "text/css; charset=utf-8"
                    if filename.endswith(".css")
                    else "text/javascript; charset=utf-8"
                )
            ),
        )

    def do_POST(self):
        if (
            self.headers.get("Host") != self.server.authority
            or self.headers.get("Origin") not in (None, "http://" + self.server.authority)
            or self.headers.get("X-Relay") != "2"
            or self.path not in ["/load", "/action", "/export", "/model"]
        ):
            return self.send_error(403)
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 5000000:
                raise ValueError("Use a workbook under five megabytes.")
            body = self.rfile.read(size)
            from contextlib import nullcontext

            with nullcontext() if self.path == "/model" else LOCK:
                db = connect()
                try:
                    with db:
                        result = transact(db, self.path, body)
                finally:
                    db.close()
            if isinstance(result, bytes):
                self.reply(
                    result,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            else:
                self.reply(json.dumps(result).encode(), "application/json")
        except ValueError as err:
            self.reply(str(err).encode(), "text/plain; charset=utf-8", 400)
        except Exception:
            self.reply(
                b"Unable to process this request. Check the workbook, configuration and dependencies.",
                "text/plain",
                400,
            )


def start_server():
    try:
        return RelayServer(("127.0.0.1", 8765), Handler)
    except OSError as error:
        if error.errno not in (errno.EADDRINUSE, errno.EACCES):
            raise
        print("Port 8765 is unavailable. An older copy may still be running.", flush=True)
        # Ask the operating system to allocate a free port without a check/bind race.
        return RelayServer(("127.0.0.1", 0), Handler)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Relay project controls")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    with start_server() as server:
        url = f"http://{server.authority}/"
        print("Running Relay 3.3 from", ROOT, flush=True)
        print("Open", url, flush=True)
        print("Use this address, even if another Relay tab is open. Press Ctrl+C to stop.", flush=True)
        if not args.quiet:
            webbrowser.open(url, new=2)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
