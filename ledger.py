"""Single-writer, password-encrypted Excel history for fictional Relay records."""

from collections import defaultdict
from datetime import date, datetime, timedelta
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
from statistics import mean
from tempfile import NamedTemporaryFile
from threading import Lock

from msoffcrypto.format.ooxml import OOXMLFile
from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import ColorScaleRule, DataBarRule
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

LOCK = Lock()
FIELDS = (
    "kind",
    "key",
    "name",
    "project",
    "item",
    "start",
    "due",
    "confirmed",
    "actual",
)
HEADERS = (
    "Type",
    "Reference",
    "Person",
    "Project",
    "Description",
    "Start",
    "Due",
    "Confirmed",
    "Actual",
)
DERIVED = ("Days taken", "Days vs due", "Days vs confirmed", "Outcome")
KINDS = ("Payment", "Delivery")


def iso(value):
    if isinstance(value, datetime):
        return value.date().isoformat()
    if not value:
        return ""
    return date.fromisoformat(str(value)).isoformat()


def validate(record):
    r = {k: str(record.get(k) or "").strip() for k in FIELDS}
    if r["kind"] not in KINDS or not all(r[k] for k in ("key", "name", "start", "due")):
        raise ValueError("Provide type, reference, person, start and due date.")
    if any(len(v) > 512 or any(ord(c) < 32 for c in v) for v in r.values()):
        raise ValueError("Use single-line fields of at most 512 characters.")
    for k in FIELDS[5:]:
        r[k] = iso(record.get(k))
        if r[k] and (r[k] < "1901-01-01" or r[k] < r["start"]):
            raise ValueError("Dates cannot precede the start. Use years after 1900.")
    return r


def diff(r, k):
    if r["actual"] and r[k]:
        return (date.fromisoformat(r["actual"]) - date.fromisoformat(r[k])).days


def summarize(records):
    groups = defaultdict(list)
    for row in records:
        groups[row["name"], row["kind"]].append(row)
    results = []
    for (name, kind), history in sorted(groups.items()):
        completed = sorted(
            (r for r in history if r["actual"]),
            key=lambda r: (r["actual"], r["key"]),
            reverse=True,
        )[:20]
        delta = [diff(r, "due") for r in completed]
        promised = [diff(r, "confirmed") for r in completed if r.get("confirmed")]
        results.append(
            dict(
                name=name,
                kind=kind,
                count=len(completed),
                total=len(history),
                averageDays=(
                    round(mean(diff(r, "start") for r in completed), 1)
                    if completed
                    else None
                ),
                averageLate=round(mean(delta), 1) if delta else None,
                onTime=round(100 * mean(d <= 0 for d in delta), 1) if delta else None,
                score=(
                    round(mean(max(0, 100 - 5 * max(0, d)) for d in delta))
                    if delta
                    else None
                ),
                confirmedCount=len(promised),
                averageConfirmed=round(mean(promised), 1) if promised else None,
            )
        )
    return results


def append(ws, values):
    ws.append(values)
    for cell in ws[ws.max_row]:
        if isinstance(cell.value, str):
            cell.data_type = "s"  # Treat user entries as literal text, including leading equals signs.
        if isinstance(cell.value, date):
            cell.number_format = "yyyy-mm-dd"


def style(ws, widths):
    ws.freeze_panes = "C2"
    ws.sheet_view.showGridLines = False
    ws.auto_filter.ref = ws.dimensions
    ws.row_dimensions[1].height = 30
    for i, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = width
    for n, row in enumerate(ws.rows, 1):
        for cell in row:
            cell.fill = PatternFill(
                "solid",
                fgColor="12493F" if n == 1 else ("EAF5F1" if n % 2 == 0 else "FFFFFF"),
            )
            cell.font = Font(
                name="Calibri",
                size=11,
                bold=n == 1,
                color="FFFFFF" if n == 1 else "173A32",
            )
            cell.alignment = Alignment(vertical="center")
        if n > 1:
            ws.row_dimensions[n].height = 22


def workbook(records):
    book = Workbook()
    summary = book.active
    summary.title = "Overview"
    summary.append(
        [
            "Person",
            "Type",
            "Scored",
            "All rows",
            "Mean days",
            "Days vs due",
            "On time",
            "Score / 100",
            "Confirmed",
            "Days vs confirmed",
        ]
    )
    for r in summarize(records):
        append(
            summary,
            [
                r["name"],
                r["kind"],
                r["count"],
                r["total"],
                r["averageDays"],
                r["averageLate"],
                r["onTime"] / 100 if r["onTime"] is not None else None,
                r["score"],
                r["confirmedCount"],
                r["averageConfirmed"],
            ],
        )
        summary.cell(summary.max_row, 7).number_format = "0.0%"
    style(summary, [28, 16, 12, 12, 16, 18, 16, 23, 16, 24])
    if summary.max_row > 1:
        summary.conditional_formatting.add(
            f"H2:H{summary.max_row}",
            DataBarRule(
                start_type="num",
                start_value=0,
                end_type="num",
                end_value=100,
                color="6ECEAD",
            ),
        )
        summary.conditional_formatting.add(
            f"G2:G{summary.max_row}",
            ColorScaleRule(
                start_type="num",
                start_value=0,
                start_color="FFB59F",
                end_type="num",
                end_value=1,
                end_color="AAE7C9",
            ),
        )
    sheet = book.create_sheet("History")
    sheet.append(HEADERS + DERIVED)
    for r in records:
        late = diff(r, "due")
        outcome = (
            "Open"
            if late is None
            else "Early" if late < 0 else "Late" if late > 0 else "On time"
        )
        append(
            sheet,
            [r[k] for k in FIELDS[:5]]
            + [date.fromisoformat(r[k]) if r[k] else None for k in FIELDS[5:]]
            + [diff(r, "start"), late, diff(r, "confirmed"), outcome],
        )
    style(sheet, [16, 22, 28, 24, 55, 16, 16, 16, 16, 16, 18, 24, 14])
    notes = book.create_sheet("Method")
    for line in [
        "Relay   /   Fictional data only",
        "Save changes in Relay. This workbook is rebuilt on each save. Do not add sheets or edit directly.",
        "Use one writer at a time. Close Excel and let OneDrive finish syncing before the next writer opens Relay.",
        "Each type is independent. The most recent 20 completed records per person determine the summary.",
        "Mean days measures start to actual. Negative differences mean early. Positive differences mean late.",
        "Confirmed counts completed records with a confirmed date. Open rows are excluded from all averages.",
        "Score averages 100 points minus 5 per day late against the original due date, minimum zero per record.",
        "This is an operational punctuality indicator, not a credit rating. Check sample sizes before interpreting.",
    ]:
        notes.append([line])
    style(notes, [125])
    notes.freeze_panes = None
    notes.auto_filter.ref = None
    buf = BytesIO()
    book.save(buf)
    return buf.getvalue()


def read(raw, password):
    try:
        src = OOXMLFile(BytesIO(raw))
        src.load_key(password=password, verify_password=True)
        plain = BytesIO()
        src.decrypt(plain, verify_integrity=True)
        book = load_workbook(plain, read_only=True)
    except Exception as error:
        raise ValueError("Check the password and encrypted history file.") from error
    try:
        if book.sheetnames != ["Overview", "History", "Method"]:
            raise ValueError("Only Relay history workbooks are supported.")
        rows = iter(book["History"].values)
        if next(rows) != HEADERS + DERIVED:
            raise ValueError(
                "History columns have changed. Restore a known good version."
            )
        result = [validate(dict(zip(FIELDS, row))) for row in rows if any(row)]
        if len({(r["kind"], r["key"]) for r in result}) != len(result):
            raise ValueError("Duplicate references in the same category.")
        return result
    finally:
        book.close()


def digest(raw):
    return sha256(raw).hexdigest()


def write(path, records, password, previous):
    cipher = BytesIO()
    OOXMLFile(BytesIO(workbook(records))).encrypt(password, cipher)
    raw = cipher.getvalue()
    if read(raw, password) != records:
        raise ValueError("Could not verify encrypted workbook. No changes written.")
    tmp = None
    try:
        with NamedTemporaryFile(dir=path.parent, delete=False) as file:
            tmp = Path(file.name)
            file.write(raw)
            file.flush()
            os.fsync(file.fileno())
        if (path.read_bytes() if path.exists() else None) != previous:
            raise ValueError("History changed. Unlock again before saving.")
        os.replace(tmp, path)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)
    return raw


def demo():
    for n, name in enumerate(["Avery Stone", "Daniel Cho", "Omar Haddad"]):
        for i, offset in enumerate(
            [[-4, 0, 1, -2, 0], [4, -3, 2, 1, 5], [12, 6, 0, 8, 2]][n]
        ):
            start = date(2026, i + 6, 1)
            yield dict(
                name=name,
                key=f"DEMO-P-{n+1}-{i+1}",
                kind="Payment",
                item="Fictional invoice",
                project="Demo",
                start=start,
                due=start + timedelta(days=30),
                confirmed=start + timedelta(days=30 + i % 3),
                actual=start + timedelta(days=30 + offset),
            )


def run(payload, data):
    configured = os.getenv("RELAY_LEDGER")
    path = (
        Path(configured).expanduser()
        if configured
        else Path.home() / ".relay" / "History.xlsx"
    )
    if not path.is_absolute() or path.suffix.lower() != ".xlsx":
        raise ValueError(
            "Set RELAY_LEDGER to a full Excel workbook path ending in .xlsx."
        )
    action = payload["action"]
    password = payload.get("password", "")
    if not isinstance(password, str) or not password:
        raise ValueError("Enter the history password.")
    with LOCK:
        if action == "create":
            if len(password.strip()) < 12 or len(password) > 128:
                raise ValueError("Choose a password of 12 to 128 characters.")
            if path.exists():
                raise ValueError("History exists. Unlock it instead.")
            if not configured:
                path.parent.mkdir(parents=True, exist_ok=True)
            if not path.parent.is_dir():
                raise ValueError(
                    "Set RELAY_LEDGER to a workbook inside an existing synced folder."
                )
            records = []
            raw = write(path, records, password, None)
        else:
            if not path.is_file():
                raise ValueError(
                    "No history here yet. Create a workbook or check the synced folder."
                )
            raw = path.read_bytes()
            records = read(raw, password)
            if action != "unlock":
                if payload.get("version") != digest(raw):
                    raise ValueError("History changed. Unlock again before saving.")
                if path.with_name("~$" + path.name).exists():
                    raise ValueError("Close Excel before updating history.")
                indexed = {(r["kind"], r["key"]): r for r in records}
                if action == "save":
                    r = validate(payload["record"])
                    indexed[r["kind"], r["key"]] = r
                elif action in ("import", "demo"):
                    incoming = (
                        demo()
                        if action == "demo"
                        else (dict(r, kind="Delivery") for r in data["completed"])
                    )
                    for row in incoming:
                        r = validate(row)
                        k = r["kind"], r["key"]
                        if k not in indexed:
                            indexed[k] = r
                        elif action == "import":
                            if any(
                                indexed[k][f] != r[f]
                                for f in ("name", "project", "start", "due", "item")
                            ):
                                raise ValueError(
                                    "Delivery reference conflict. Check "
                                    + r["key"]
                                    + " before importing."
                                )
                            if not indexed[k]["actual"]:
                                indexed[k] = dict(indexed[k], actual=r["actual"])
                            elif indexed[k]["actual"] != r["actual"]:
                                raise ValueError(
                                    "Receipt date conflict for "
                                    + r["key"]
                                    + ". Review history."
                                )
                else:
                    raise ValueError("Unknown history action.")
                updated = list(indexed.values())
                if updated != records:
                    raw = write(path, updated, password, raw)
                    records = updated
        return dict(
            version=digest(raw),
            records=records,
            summary=summarize(records),
            location=str(path),
        )
