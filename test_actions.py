"""Offline integration checks. All remote results are simulated."""

from pathlib import Path
from unittest.mock import patch
from io import BytesIO
import sys, json
import app, intelligence

raw = Path(sys.argv[1]).read_bytes()
s = app.empty()


def run(action, **kwargs):
    return app.apply(raw, s, dict(action=action, name="Avery Stone", **kwargs))


def simulated(result):
    envelope = {
        "output": [{"content": [{"type": "output_text", "text": json.dumps(result)}]}]
    }
    return patch.object(
        intelligence, "urlopen", return_value=BytesIO(json.dumps(envelope).encode())
    )


with patch.dict("os.environ", {"OPENAI_API_KEY": "mock-only"}):
    with simulated(
        {
            "lead": "I’m escalating these outstanding items.",
            "ask": "Please confirm a delivery date for each item.",
        }
    ):
        run("generate")
        assert s["reviews"]["Avery Stone"]["source"] == "OpenAI"
    with simulated(
        {"lead": "Escalation by Friday", "ask": "Please confirm a delivery date."}
    ):
        try:
            run("generate")
        except ValueError:
            pass
        else:
            raise AssertionError("Invented deadline accepted")
    reply = "The grading plan will be ready Thursday. The stormwater response is still awaiting municipal feedback."
    local = run("analyze", reply=reply)["updates"]
    assert [u["key"] for u in local] == ["OI-002", "OI-001"]
    with simulated(
        {"updates": local + [dict(key="OI-002", kind="Blocked", quote="fabricated")]}
    ):
        assert run("analyze", reply=reply, remote=True)["updates"] == local
    run("note", reply=reply, selected=local[:1])
    assert len(s["notes"]) == 1 and not s["received"]
    assert not run("analyze", reply="I will do it soon.")["updates"]
run("receive", key="OI-001")
run("settings", gap=10, threshold=2, window=3)
book = app.openpyxl.load_workbook(
    BytesIO(app.process(raw, s["received"], True, s["options"], s["notes"]))
)
assert book["Settings"]["B3"].value == 10
assert book["Register"]["L2"].value == "Received"
assert "Thursday" in book["Register"]["R3"].value
print("Passed simulated OpenAI tests, edit guards, reply matches, settings and export.")
