"""Local writing checks on the unmodified workbook. Run with the workbook path."""

import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collections import Counter
from copy import deepcopy
import json

from engine import core as app, intelligence, writer


def run(raw):
    training = {row[:4] for row in writer.EXAMPLES}
    unseen = set(writer.HELD_OUT)
    assert training.isdisjoint(unseen)
    assert training | unseen == set(writer.contexts)
    assert len(unseen) == 12
    # Make sure novel contexts produce novel combinations of phrases.
    seen_outputs = {text.replace("|", " ").strip() for *_, text in writer.EXAMPLES}
    assert all(" ".join(writer.compose(*c)) not in seen_outputs for c in unseen)
    for stage, internal, many, blocked in writer.contexts:
        result = writer.compose(stage, internal, many, blocked)
        assert all(intelligence.language_checks(stage, *result).values()), result
    d = app.process(raw)
    report = intelligence.audit_drafts(d)
    assert report["heldOutPassed"] == report["heldOutTotal"] == 12
    assert report["wordingPassed"] == report["drafts"] == 13
    assert report["itemsVerified"] == report["items"] == 18
    assert report["holds"] == 2
    assert report["probesPassed"] == report["probesTotal"] == 8
    indexed = {r["key"]: r for r in d["rows"]}
    assert Counter(k for letter in d["drafts"] for k in letter["keys"]) == Counter(
        k for k, r in indexed.items() if r["stage"] in writer.STAGES
    )
    for letter in d["drafts"]:
        rows = [indexed[k] for k in letter["keys"]]
        checks = intelligence.verify(letter, rows, d, letter["lead"], letter["ask"])
        assert all(checks.values()) != letter["hold"]
        if letter["hold"]:
            continue

        def rejected(candidate):
            return not all(
                intelligence.verify(
                    candidate, rows, d, candidate["lead"], candidate["ask"]
                ).values()
            )

        assert rejected(dict(letter, email=""))
        assert rejected(dict(letter, keys=[]))
        assert rejected(
            dict(letter, stage="Firm" if letter["stage"] != "Firm" else "Friendly")
        )
        assert rejected(dict(letter, ask=letter["ask"] + " You promised this."))
        missing = deepcopy(letter)
        missing["lines"][0] = missing["lines"][0].replace(app.nice(rows[0]["due"]), "")
        assert rejected(missing)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    run(Path(sys.argv[1]).read_bytes())
