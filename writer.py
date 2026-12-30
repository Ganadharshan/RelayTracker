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
        "I’m checking in on|the overdue item below.|Could you share a quick update?|",
    ),
    (
        "Friendly",
        False,
        True,
        True,
        "I’m checking in on|the overdue items below.|Could you share an update on each item?|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Friendly",
        True,
        True,
        False,
        "Quick check on|the overdue items below.|Could you share an update on each item?|",
    ),
    (
        "Friendly",
        True,
        False,
        True,
        "Quick check on|the overdue item below.|Could you share a quick update?|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Firm",
        False,
        False,
        False,
        "I’m following up again on|the overdue item below.|Please confirm a delivery date.|",
    ),
    (
        "Firm",
        False,
        True,
        True,
        "I’m following up again on|the overdue items below.|Please confirm a delivery date for each item.|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Firm",
        True,
        True,
        False,
        "Following up on|the overdue items below.|Please confirm a delivery date for each item.|",
    ),
    (
        "Firm",
        True,
        False,
        True,
        "Following up on|the overdue item below.|Please confirm a delivery date.|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Escalate",
        False,
        False,
        True,
        "I’m escalating|the overdue item below.|Please confirm a delivery date and flag any remaining obstacles.|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Escalate",
        False,
        True,
        False,
        "I’m escalating|the overdue items below.|Please confirm a delivery date for each item and flag any remaining obstacles.|",
    ),
    (
        "Escalate",
        True,
        True,
        True,
        "We need to resolve|the overdue items below.|Please confirm a delivery date for each item and flag any remaining obstacles.|That will help us coordinate the work waiting on your input.",
    ),
    (
        "Escalate",
        True,
        False,
        False,
        "We need to resolve|the overdue item below.|Please confirm a delivery date and flag any remaining obstacles.|",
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
            and (("waiting on your input" in request) == blocked)
            and (("I’m" not in lead) == internal)
            and (("update" in request) == (stage == "Friendly"))
            and (("delivery date" in request) == (stage != "Friendly"))
            and (
                ("escalating" in lead or "need to resolve" in lead)
                == (stage == "Escalate")
            )
            and (("obstacles" in request) == (stage == "Escalate"))
        )
        outcomes.append((stage, internal, many, blocked, correct))
    return tuple(outcomes)
