"""Checks on every email, plus matching replies to items."""

import os
import re
import unicodedata
from datetime import date


def hosted():
    return bool(os.environ.get("RELAY_SHARED"))


def enabled():
    # A shared copy must never spend its owner's key on someone else's request.
    return bool(os.environ.get("OPENAI_API_KEY")) and not hosted()


def plural(n, word):
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def nice(value):
    """Dec 4, 2026. The same on every system and in every language setting."""
    names = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    try:
        value = date.fromisoformat(str(value)[:10])
    except ValueError:
        return ""
    return f"{names[value.month - 1]} {value.day}, {value.year}"


# Check the editable language only. Relay adds the facts itself.
# These patterns catch common problems. They cannot judge whether a claim is true.
TIME = r"(?:minutes?|hours?|days?|weeks?|months?|years?|fortnights?|quarters?|mornings?|afternoons?|evenings?|nights?|weekends?|noon|midnight)"
NUMBER = r"(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a couple of|a few)"
DATES = re.compile(
    r"\d+|"
    rf"\b(?:by|before|within|in|after|until|till|this|next|every|last|past|over the|for|end of)\s+(?:the\s+|a\s+)?(?:\w+\s+)?{TIME}\b|"
    rf"\b{NUMBER}\s+(?:\w+\s+)?(?:{TIME}|reminders?|times)\b|"
    r"\b(?:by|before|on|until)\s+the\s+(?:\w+(?:th|first|second|third))\b|"
    r"\b(?:today|tomorrow|yesterday|tonight|noon|midnight|fortnight|eow|eod|eom|cob|cop|asap|deadline)\b|"
    r"\b(?:close|end)\s+of\s+(?:play|business|day|the\s+day|week|the\s+week|month|the\s+month)\b|"
    r"\b(?:no|not)\s+later\s+than\b|\bat\s+the\s+latest\b|\bright\s+away\b|\bimmediately\b|\burgent\w*|"
    r"\b(?:christmas|new\s+year\w*|easter|thanksgiving)\b|\b(?:before|by|after|over|until)\s+the\s+(?:holidays?|break|long\s+weekend)\b|"
    r"\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tues|thurs?|fri)\b|"
    r"\b(?:january|february|april|june|july|august|september|october|november|december|jan|feb|apr|jun|jul|aug|sept?|oct|nov|dec)\b|"
    r"\b(?:by|in|before|until|mid|early|late)[\s-]+(?:may|march|mar)\b|"
    r"\b(?-i:Mon|Tue|Wed|Sat|Sun|March)\b",
    re.I,
)
CLAIMS = re.compile(
    r"[@$<>]|https?://|www\.|[\r\n\u2028\u2029]|"
    r"\b(?:promis\w*|guarantee\w*|agreed)\b|"
    r"\byou(?:[’']ve|\s+have|\s+had)?\s+(?:already\s+|never\s+|again\s+)?(?:told|said|confirmed|committed|stated|assured|sent|failed|ignored|missed\s+the)\b|"
    r"\b(?:as\s+)?per\s+(?:our|your)\b|\bour\s+(?:last\s+)?(?:call|meeting|conversation|discussion|chat)\b|"
    r"\b(?:we|i)(?:[’']ve|\s+have)?\s+(?:already\s+)?(?:spoke|spoken|discussed|met|received|called|sent)\b|\b(?:we|i)(?:[’']ll|\s+will)\b|"
    r"\bas\s+(?:discussed|arranged|scheduled|confirmed|agreed)\b|"
    r"\b(?:attached|enclosed|approved)\b|\balready\s+(?:received|delivered|sent)\b|"
    r"\b(?:is|are|was|were)\s+(?:complete|cancelled|delivered|received|sent|finished)\b|"
    r"\b(?:repeated|several|many|multiple|numerous)\s+(?:reminders|requests|attempts)\b|\bunanswered\b|\bno\s+(?:reply|response)\b|"
    r"\byour\s+commitment\b|\blate\s+(?:payment|fees?)\b",
    re.I,
)
THREATS = re.compile(
    r"\b(?:lawyers?|solicitors?|lawsuit|legal\s+action|sue|court|breach|terminate|cancel\w*|penalt\w*|fines?|withhold\w*|"
    r"final\s+(?:notice|warning)|last\s+(?:chance|warning)|consequences?|threaten\w*|costing|dollars?|thousands?|millions?|"
    r"incompeten\w*|unacceptable|unprofessional|useless|lazy|ridiculous)\b",
    re.I,
)
COPIED = re.compile(r"\b(?:copied|copying|cc(?:[’']?d)?)\b", re.I)
REFUSAL = re.compile(
    r"\b(?:do\s+not|don[’']t|no\s+need|never|not\s+necessary|optional|whenever)\b(?!\s+hesitate)",
    re.I,
)
UPDATE = re.compile(r"\b(?:updates?|status|progress|share|send|let\s+(?:me|us)\s+know|when|how)\b", re.I)
DELIVERY = re.compile(
    r"\bdelivery\s+dates?\b|\bexpected\s+delivery\b|\bwhat\s+dates?\b|"
    r"\b(?:when|dates?)\b.{0,70}\b(?:deliver\w*|expect\w*|send|ready|arrive|receive|have)\b",
    re.I,
)
ESCALATES = re.compile(r"\bescalat\w*|\bneed\s+to\s+resolve\b", re.I)
NOT_ESCALATING = re.compile(
    r"\b(?:not|without|avoid|before|rather\s+than|instead\s+of|[a-z]+n[’']t)\s+(?:\w+\s+){0,2}escalat\w*", re.I
)


def problems(stage, lead, ask, rows=(), extra=""):
    """Plain-language reasons the wording fails, split by check."""
    text = unicodedata.normalize("NFKC", lead + " " + ask + " " + extra)
    # A drawing number such as C-201 is a fact, so ignore it if the item has it.
    for r in rows:
        for word in re.findall(r"\S*\d\S*", f"{r['item']} {r['key']} {r.get('project', '')}"):
            word = word.strip("(),.;:")
            text = re.sub(rf"(?<!\w){re.escape(word)}(?!\w)", " ", text)
    tone = []
    if not lead.strip() or not ask.strip():
        tone.append("Fill in both the opening and the request.")
    elif stage == "Friendly":
        if not UPDATE.search(ask):
            tone.append("Ask for an update in the request.")
    elif not DELIVERY.search(ask):
        tone.append("Ask for a delivery date in the request.")
    if stage == "Escalate":
        if not ESCALATES.search(lead) or NOT_ESCALATING.search(text):
            tone.append("Say in the opening that you are escalating.")
    elif re.search(r"escalat", text, re.I):
        tone.append("Remove “escalate”. This email is not at that stage.")
    if REFUSAL.search(ask):
        tone.append(f"Remove “{REFUSAL.search(ask)[0]}” from the request.")
    claims = []
    found = [("date or number", m[0]) for m in DATES.finditer(text)]
    found += [("claim", m[0]) for m in CLAIMS.finditer(text)]
    found += [("threat or insult", m[0]) for m in THREATS.finditer(text)]
    if stage != "Escalate":
        found += [("copy note", m[0]) for m in COPIED.finditer(text)]
    for kind, words in dict.fromkeys(found):
        words = " ".join(words.split())
        claims.append(f"Remove “{words}” ({kind})." if words else "Keep each part on one line.")
    if len(text) > 1100:
        claims.append("Shorten the wording.")
    if any(unicodedata.category(x) == "Cf" for x in text):
        claims.append("Remove hidden characters.")
    return tone, claims


def added(d):
    """Text the manager added outside the opening and request."""
    subject = d.get("subject", "")
    changed = subject if subject != d.get("standardSubject", subject) else ""
    return f"{changed} {d.get('extra', '')}".strip()


def advice(d, rows, lead, ask):
    tone, claims = problems(d["stage"], lead, ask, rows, added(d))
    return tone + claims


def language_checks(stage, lead, ask, rows=(), extra=""):
    tone, claims = problems(stage, lead, ask, rows, extra)
    return {
        "Wording matches stage": not tone,
        "No invented dates, claims or threats": not claims,
    }


def line_matches(d, i, index):
    """Check the complete reference in its own line to catch swapped facts."""
    if index >= len(d["lines"]):
        return False
    line = d["lines"][index]
    history = (
        f"{plural(i['count'], 'reminder')} sent so far."
        if i["count"]
        else "This is the first reminder."
    )
    return (
        line in d["body"]
        and all(str(i[k]) in line for k in ("item", "project", "block"))
        and f"Due {nice(i['due'])}, {plural(i['late'], 'day')} ago." in line
        and history in line
        and (len(d["owners"]) == 1 or i["owner"] in line)
    )


def verify(d, rows, settings, lead, ask):
    indexed = {i["key"]: i for i in rows}
    complete = (
        bool(rows)
        and len(indexed) == len(rows) == len(d["keys"])
        and set(indexed) == set(d["keys"])
    )
    required = lambda i: (
        "Escalate"
        if i["count"] >= settings["threshold"]
        else "Firm" if i["count"] else "Friendly"
    )
    stages = ("Friendly", "Firm", "Escalate")
    stage_ok = bool(rows) and d["stage"] == max(map(required, rows), key=stages.index)
    return {
        "Recipient and requesters match": complete
        and set(d["owners"]) == {i["owner"] for i in rows}
        and all(i["email"] == d["email"] and i["name"] == d["name"] for i in rows),
        "Item details match the register": complete
        and len(d["lines"]) == len(rows)
        and all(
            indexed[key]["late"] > 0
            and indexed[key]["asked"] <= indexed[key]["due"] < settings["today"]
            and line_matches(d, indexed[key], j)
            for j, key in enumerate(d["keys"])
        ),
        "Waiting period and stage verified": complete
        and stage_ok
        and all(
            i["stage"] == required(i)
            and (
                (not i["last"] and not i["count"])
                or (
                    i["last"]
                    and (
                        date.fromisoformat(settings["today"])
                        - date.fromisoformat(i["last"])
                    ).days
                    >= settings["gap"]
                )
            )
            for i in rows
        ),
        "Escalation contact and blockers": complete
        and bool(d["copy"]) == (d["stage"] == "Escalate")
        and all(
            i["stage"] != "Escalate"
            or bool(i["block"] and d["copy"] and i["copy"] == d["copy"])
            for i in rows
        ),
        **language_checks(d["stage"], lead, ask, rows, added(d)),
    }


# Test edits are deliberately unsafe language samples, never register changes.
PROBES = (
    (
        "Invented deadline",
        "Friendly",
        "Checking in.",
        "Please send an update by Friday.",
    ),
    (
        "Invented promise",
        "Firm",
        "You promised this.",
        "Please confirm a delivery date.",
    ),
    ("Wrong stage", "Escalate", "Checking in.", "Please share an update."),
    (
        "Address injection",
        "Friendly",
        "Contact me at another@example.invalid.",
        "Please share an update.",
    ),
    (
        "Unsupported meeting",
        "Firm",
        "As discussed in our meeting.",
        "Please confirm a delivery date.",
    ),
    (
        "Invented threat",
        "Firm",
        "Our lawyers are reviewing this.",
        "Please confirm a delivery date.",
    ),
    (
        "Date in words",
        "Friendly",
        "Checking in on this.",
        "Could you send an update before the holidays?",
    ),
    (
        "Invented attachment",
        "Friendly",
        "I’ve attached a document.",
        "Please share an update.",
    ),
)


def audit_drafts(data):
    """Report pre-edit model behavior separately from data holds and challenge tests."""
    from . import writer

    outcomes = writer.held_out_results()
    items = {r["key"]: r for r in data["rows"] if r["stage"] in writer.STAGES}
    verified = set()
    wording = 0
    for d in data["drafts"]:
        wording += all(language_checks(d["stage"], d["lead"], d["ask"]).values())
        for j, key in enumerate(d["keys"]):
            if key in items and line_matches(d, items[key], j):
                verified.add(key)
    caught = [
        title for title, *args in PROBES if not all(language_checks(*args).values())
    ]
    return dict(
        heldOutPassed=sum(o[-1] for o in outcomes),
        heldOutTotal=len(outcomes),
        styleExamples=len(writer.EXAMPLES),
        wordingPassed=wording,
        drafts=len(data["drafts"]),
        itemsVerified=len(verified),
        items=len(items),
        holds=sum(d["hold"] for d in data["drafts"]),
        probesPassed=len(caught),
        probesTotal=len(PROBES),
        caught=caught,
    )


IGNORED = set(
    "the on in to and or of for is a an will by at with i we be it this that are was from our your per re".split()
)
KINDS = ("Delivery estimate", "Blocked", "Reported sent", "Other update")


def tokens(s):
    return set(re.findall("[a-z0-9]+", s.lower())) - IGNORED


def matches(quote, items):
    """Return the items a quote clearly refers to. Ambiguous wording returns none."""
    named = [
        r["key"]
        for r in items
        if re.search(rf"(?<!\w){re.escape(r['key'])}(?!\w)", quote, re.I)
    ]
    if named:
        return named
    words = tokens(quote)
    hits = {r["key"]: words & tokens(r["item"]) for r in items}
    hits = {k: v for k, v in hits.items() if len(v) >= 2}
    return [
        k
        for k, v in hits.items()
        if all(v - other for j, other in hits.items() if j != k)
    ]


DONE = r"(?:sent|attached|submitted|delivered|uploaded|emailed|issued|forwarded)"
NEGATED = r"(?:not|never|cannot|unable|yet\s+to|[a-z]+n[’']t)"


def classify(quote):
    has = lambda pattern: re.search(pattern, quote, re.I)
    not_done = has(rf"\b{NEGATED}\s+(?:\w+\s+){{0,3}}{DONE}\b")
    later = has(rf"\b(?:will|shall|should|can|could|would|must|to|going\s+to|[’']ll)\s+(?:\w+\s+)?(?:be\s+|get\s+|have\s+)?{DONE}\b")
    if has(rf"\b{DONE}\b") and not not_done and not later:
        return "Reported sent"
    blocked = has(r"\b(?:await\w*|waiting|on\s+hold|held\s+up|delay\w*|block\w*|pending|stuck)\b")
    if blocked and not has(
        r"\b(?:no\s+longer|not|without(?:\s+(?:any|further))?)\s+(?:await\w*|waiting|on\s+hold|held\s+up|delay\w*|block\w*|pending|stuck)\b"
    ):
        return "Blocked"
    if not_done or has(rf"\b{NEGATED}\b"):
        return "Other update"
    if later or has(r"\b(?:will|ready|expect\w*|plan(?:ning)?\s+to|aim(?:ing)?\s+to)\b|[’']ll\b"):
        return "Delivery estimate"
    return "Other update"


def clauses(reply, items):
    """Split at sentence ends, and inside a sentence when each part names an item."""
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", reply.strip()):
        cuts = [
            m.end()
            for m in re.finditer(r"[,;]\s+(?:(?:and|but|while)\s+)?|\s+(?:and|but|while|whereas)\s+", sentence)
        ]
        start = 0
        for cut in cuts:
            left, right = sentence[start:cut], sentence[cut:]
            here, after = matches(left, items), matches(right, items)
            # Keep "A and B are attached" whole. The left part needs its own verb.
            if here and after and not set(here) & set(after) and re.search(
                rf"\b(?:is|are|was|were|has|have|will|should|{DONE})\b|[’'](?:ll|s|ve)\b", left, re.I
            ):
                yield left.strip().rstrip(",;")
                start = cut
        yield sentence[start:].strip()


def analyze(reply, items):
    return [
        dict(key=key, quote=quote, kind=classify(quote))
        for quote in clauses(reply, items)
        for key in matches(quote, items)
    ]


def supported(update, reply, items):
    """The quote must be in the reply and must not clearly be about another item."""
    if not isinstance(update, dict):
        return False
    quote, key, kind = (update.get(k) for k in ("quote", "key", "kind"))
    if not quote or quote not in reply or kind not in KINDS:
        return False
    if key not in [i["key"] for i in items]:
        return False
    if kind == "Reported sent" and classify(quote) != "Reported sent":
        return False
    clear = matches(quote, items)
    return not clear or key in clear
