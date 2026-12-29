"""Small conditional neural language model. Only approved sentence paths can be decoded."""

import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np
from itertools import product
from functools import lru_cache


# Style examples are synthetic. No names, item data or deadlines in the model.
def examples(stage, internal, many, blocked):
    noun = "items" if many else "item"
    if stage == "Friendly":
        lead = (
            "Just checking in on"
            if internal
            else "I hope you’re well. I’m following up on"
        )
        ask = "Could you share an update when you have a moment?"
    elif stage == "Firm":
        lead = "Following up again on" if internal else "I’m writing again about"
        ask = (
            "Please confirm when you can deliver each item."
            if many
            else "Please confirm a delivery date."
        )
    else:
        lead = "We need to resolve" if internal else "I’m escalating"
        ask = (
            "Please provide a delivery date for each item and flag any remaining obstacles."
            if many
            else "Please confirm a delivery date and flag any remaining obstacles."
        )
    if blocked:
        ask += " This will help us plan the dependent work."
    return lead + " the overdue " + noun + " below.", ask


contexts = list(
    product(
        ["Friendly", "Firm", "Escalate"], [False, True], [False, True], [False, True]
    )
)
corpus = {c: examples(*c) for c in contexts}
vocab = sorted(
    {w for pair in corpus.values() for line in pair for w in line.split()}
    | {"<end>", "<start>"}
)
eye = np.eye(len(vocab))


def features(c, part, h):
    a, b = (["<start>"] * 2 + h)[-2:]
    return np.r_[
        [c[0] == s for s in ("Friendly", "Firm", "Escalate")],
        c[1:],
        part,
        len(h) / 15,
        1,
        eye[vocab.index(a)],
        eye[vocab.index(b)],
    ].astype(float)


@lru_cache
def train():
    X, Y = [], []
    for c, pair in corpus.items():
        for part, line in enumerate(pair):
            h = []
            for word in line.split() + ["<end>"]:
                X.append(features(c, part, h))
                Y.append(eye[vocab.index(word)])
                h.append(word)
    X, Y = np.array(X), np.array(Y)
    rng = np.random.default_rng(41)
    W = [rng.normal(0, 0.1, (X.shape[1], 48)), rng.normal(0, 0.1, (48, len(vocab)))]
    m = [0, 0]
    v = [0, 0]
    for step in range(110):
        hidden = np.tanh(X @ W[0])
        logits = hidden @ W[1]
        p = np.exp(logits - logits.max(axis=1, keepdims=True))
        error = p / p.sum(axis=1, keepdims=True) - Y
        for i, g in enumerate(
            [X.T @ ((error @ W[1].T) * (1 - hidden**2)), hidden.T @ error]
        ):
            m[i] = 0.9 * m[i] + 0.1 * g
            v[i] = 0.999 * v[i] + 0.001 * g * g
            W[i] -= 0.012 * m[i] / (np.sqrt(v[i]) + 1e-8)
    return W


def compose(stage, internal, many, blocked):
    c = (stage, internal, many, blocked)
    A, B = train()
    result = []
    for part in range(2):
        paths = [pair[part].split() + ["<end>"] for pair in corpus.values()]
        h = []
        while True:
            scores = np.tanh(features(c, part, h) @ A) @ B
            allowed = {p[len(h)] for p in paths if p[: len(h)] == h}
            word = max(sorted(allowed), key=lambda w: scores[vocab.index(w)])
            if word == "<end>":
                break
            h.append(word)
        result.append(" ".join(h))
    if tuple(result) != corpus[c]:
        raise ValueError("Draft failed tone validation. Review the model.")
    return result
