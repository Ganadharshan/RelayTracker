"""Small local neural writer. No project records, dates or addresses in training.

Each language example is segmented at natural boundaries. The model learns
the distribution over phrases for each position from the same four features.
It can combine previously unpaired segments in new contexts. There is no
target sentence or fallback lookup at prediction time.
"""

import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
from functools import lru_cache
from itertools import product
import numpy as np

STAGES = ("Friendly", "Firm", "Escalate")

# Handwritten language examples, not fabricated project records. The four
# inputs are stage, internal audience, several items, and blocked work.
# Each vertical bar separates a phrase to be predicted independently.
EXAMPLES = (
    (
        "Friendly",
        False,
        False,
        False,
        "I’m checking in on|the overdue item below.|Could you send me a quick update?|",
    ),
    (
        "Friendly",
        False,
        True,
        True,
        "I’m checking in on|the overdue items below.|Could you send me an update on each item?|Other work is waiting on these.",
    ),
    (
        "Friendly",
        True,
        True,
        False,
        "Quick check on|the overdue items below.|Could you send me an update on each item?|",
    ),
    (
        "Friendly",
        True,
        False,
        True,
        "Quick check on|the overdue item below.|Could you send me a quick update?|Other work is waiting on this.",
    ),
    (
        "Firm",
        False,
        False,
        False,
        "I’m following up because we still need|the overdue item below.|Please confirm a delivery date.|",
    ),
    (
        "Firm",
        False,
        True,
        True,
        "I’m following up because we still need|the overdue items below.|Please confirm a delivery date for each item.|Other work is waiting on these.",
    ),
    (
        "Firm",
        True,
        True,
        False,
        "We still need|the overdue items below.|Please confirm a delivery date for each item.|",
    ),
    (
        "Firm",
        True,
        False,
        True,
        "We still need|the overdue item below.|Please confirm a delivery date.|Other work is waiting on this.",
    ),
    (
        "Escalate",
        False,
        False,
        True,
        "I’m escalating because we still need|the overdue item below.|Please confirm a delivery date and tell me what is causing the delay.|Other work is waiting on this.",
    ),
    (
        "Escalate",
        False,
        True,
        False,
        "I’m escalating because we still need|the overdue items below.|Please confirm a delivery date for each item and tell me what is causing the delay.|",
    ),
    (
        "Escalate",
        True,
        True,
        True,
        "We need to resolve|the overdue items below.|Please confirm a delivery date for each item and tell me what is causing the delay.|Other work is waiting on these.",
    ),
    (
        "Escalate",
        True,
        False,
        False,
        "We need to resolve|the overdue item below.|Please confirm a delivery date and tell me what is causing the delay.|",
    ),
)

contexts = tuple(product(STAGES, (False, True), (False, True), (False, True)))
HELD_OUT = tuple(c for c in contexts if c not in {x[:4] for x in EXAMPLES})


def features(stage, internal, many, blocked):
    flags = np.array([internal, many, blocked], dtype=float) * 2 - 1
    return np.r_[np.eye(len(STAGES))[STAGES.index(stage)], flags * 0.55, 1.0]


@lru_cache(maxsize=1)
def train():
    """A shared hidden layer with four categorical outputs trained by cross entropy."""
    x = np.array([features(*example[:4]) for example in EXAMPLES])
    segments = [example[4].split("|") for example in EXAMPLES]
    vocab = [sorted(set(part)) for part in zip(*segments)]
    y = np.hstack(
        [
            np.eye(len(v))[[v.index(row[i]) for row in segments]]
            for i, v in enumerate(vocab)
        ]
    )
    cuts = np.cumsum([len(v) for v in vocab])[:-1]
    rng = np.random.default_rng(17)
    a = rng.normal(0, 0.08, (x.shape[1], 24))
    b = rng.normal(0, 0.08, (24, y.shape[1]))
    for _ in range(320):
        hidden = np.tanh(x @ a)
        probs = []
        for logits in np.split(hidden @ b, cuts, axis=1):
            weights = np.exp(logits - logits.max(axis=1, keepdims=True))
            probs.append(weights / weights.sum(axis=1, keepdims=True))
        error = (np.hstack(probs) - y) / len(x)
        gradient = x.T @ ((error @ b.T) * (1 - hidden**2))
        b -= 0.4 * (hidden.T @ error + 0.003 * b)
        a -= 0.4 * (gradient + 0.003 * a)
    return a, b, vocab, cuts


def compose(stage, internal, many, blocked):
    a, b, vocab, cuts = train()
    logits = np.tanh(features(stage, internal, many, blocked) @ a) @ b
    opening, subject, request, reason = [
        v[int(np.argmax(s))] for v, s in zip(vocab, np.split(logits, cuts))
    ]
    return [opening + " " + subject, (request + " " + reason).strip()]


@lru_cache(maxsize=1)
def held_out_results():
    """Score observable properties, never compare a prediction to a stored answer."""
    outcomes = []
    for stage, internal, many, blocked in HELD_OUT:
        lead, request = compose(stage, internal, many, blocked)
        correct = (
            (("items below" in lead) == many)
            and (("each item" in request) == many)
            and (("waiting on these" in request) == (blocked and many))
            and (("waiting on this" in request) == (blocked and not many))
            and (("I’m" not in lead) == internal)
            and (("update" in request) == (stage == "Friendly"))
            and (("delivery date" in request) == (stage != "Friendly"))
            and (
                ("escalating" in lead or "need to resolve" in lead)
                == (stage == "Escalate")
            )
            and (("causing the delay" in request) == (stage == "Escalate"))
        )
        outcomes.append((stage, internal, many, blocked, correct))
    return tuple(outcomes)


def quick_edits(stage, many, we):
    """Ready-made wording the manager can pick with one click. Not generated."""
    items = "items" if many else "item"
    it = "them" if many else "it"
    each = " for each one" if many else ""
    i, me, im = ("We", "us", "We’re") if we else ("I", "me", "I’m")
    choices = {
        "Friendly": {
            "Neutral": (f"{im} checking on the {items} listed below.", f"Please share a status update{each}."),
            "Courteous": (f"{im} following up on the {items} below.", f"Could you share a progress update{each}? Thanks for your help."),
            "Shorter": (f"Checking on the {items} below.", f"Could you send {me} an update{each}?"),
            "Warmer": (
                f"{i} hope you’re doing well. {im} checking in on the {items} below.",
                f"When you have a moment, could you send {me} an update{each}? Thank you for your help.",
            ),
            "More direct": (f"The {items} below {'are' if many else 'is'} overdue.", f"Please send {me} a status update{each}."),
        },
        "Firm": {
            "Neutral": (f"{i} need an update on the {items} listed below.", f"Please confirm a delivery date{each}."),
            "Courteous": (f"{im} following up on the outstanding {items} below.", f"Could you please confirm a delivery date{each}?"),
            "Shorter": (f"{i} still need the {items} below.", f"When can {i.lower() if we else i} expect {it}?"),
            "Warmer": (
                f"{i} appreciate your help on this project. We still need the {items} below.",
                f"Could you give {me} a delivery date{each} so we can plan around it? Thank you.",
            ),
            "More direct": (f"The {items} below {'are' if many else 'is'} overdue and we need {it}.", f"Please reply with a delivery date{each}."),
        },
        "Escalate": {
            "Neutral": (f"{im} escalating the outstanding {items} listed below.", f"Please confirm a delivery date{each} and note any blockers."),
            "Courteous": (f"{im} escalating the {items} below so we can address the delay.", f"Could you please confirm a delivery date{each} and flag any blockers?"),
            "Shorter": (f"{im} escalating because we still need the {items} below.", f"Please confirm a delivery date{each}."),
            "Warmer": (
                f"{i}’d like your help. {im} escalating because we still need the {items} below.",
                f"Could you confirm a delivery date{each} and tell {me} if anything is in the way? Thank you.",
            ),
            "More direct": (
                f"{im} escalating because the {items} below {'are' if many else 'is'} still outstanding.",
                f"Please reply with a delivery date{each} and the cause of the delay.",
            ),
        },
    }
    return {name: list(text) for name, text in choices[stage].items()}
