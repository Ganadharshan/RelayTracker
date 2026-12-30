"""OpenAI requests against a local stand-in with simulated answers. Takes the workbook path."""

import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import core, models

calls = []


class StandIn(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        calls.append(request)
        facts = json.loads(request["input"])
        if "reply" in facts:
            answer = dict(updates=[
                dict(key="OI-002", quote="grading plan was not delivered", kind="Reported sent"),
                dict(key="OI-003", quote="servicing brief is attached", kind="Reported sent"),
                dict(key="OI-004", quote="made up", kind="Blocked"),
            ])
        elif "current" in facts:
            answer = dict(
                lead="Checking in on the unit area schedule.",
                ask="Could you share an update?",
                subject="Due Friday" if facts["style"] == "invalid" else "Schedule update",
            )
        elif "stage" in facts:
            slips = facts["style"] == "bad" or (
                facts["style"] == "slips once" and "corrections" not in facts
            )
            answer = dict(
                lead="Checking in on the unit area schedule.",
                ask="Please send it by Friday." if slips else "Could you share an update?",
            )
        else:
            answer = {"ready": True}
        self.send_response(401 if "wrong" in self.headers["Authorization"] else 200)
        self.end_headers()
        content = [dict(type="output_text", text=json.dumps(answer))]
        self.wfile.write(json.dumps(dict(output=[dict(type="reasoning"), dict(type="message", content=content)])).encode())


def refused(words, **p):
    try:
        models.preview(dict(config=dict(model="gpt-6-luna", key="pretend"), name="Daniel Cho", **p), data)
    except ValueError as error:
        assert words in str(error), error
    else:
        raise AssertionError(words)


data = core.process(Path(sys.argv[1]).read_bytes())
config = dict(model="gpt-6-luna", key="pretend")
with HTTPServer(("127.0.0.1", 0), StandIn) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with patch.object(models, "ENDPOINT", f"http://127.0.0.1:{server.server_port}"):
        go = lambda **p: models.preview(dict(config=config, **p), data)
        assert go(task="test")["ready"]
        with patch.object(models, "ask_model", return_value={"ready":False}):
            try:
                go(task="test")
            except ValueError as error:
                assert "confirm" in str(error)
            else:
                raise AssertionError("Connection accepted a negative response")
        assert go(name="Daniel Cho", style="short")["caught"] == []
        sent = calls[-1]
        assert sent["text"]["format"]["strict"] and sent["store"] is False
        assert "Daniel" not in str(sent) and "pretend" not in str(sent)
        chat = dict(task="chat", current=dict(subject="Checking in", lead="Following up.", ask="Any update?"), history=["Be concise"])
        response = go(name="Daniel Cho", style="Make it warmer", **chat)
        assert response["subject"] == "Schedule update"
        sent = calls[-1]
        assert json.loads(sent["input"])["history"] == chat["history"]
        assert json.loads(sent["input"])["current"] == chat["current"]
        assert "subject" in sent["text"]["format"]["schema"]["required"]
        refused("Friday", style="invalid", **chat)
        fixed = go(name="Daniel Cho", style="slips once")
        assert fixed["caught"] == ["Remove “Friday” (date or number)."]
        refused("Friday", style="bad")
        updates = go(task="reply", name="Avery Stone", reply="The grading plan was not delivered. The servicing brief is attached.")["updates"]
        assert [u["key"] for u in updates] == ["OI-003"]
        config = dict(model="gpt-6-luna", key="wrong")
        try:
            go(task="test")
        except ValueError as error:
            assert "rejected the key" in str(error)
        else:
            raise AssertionError("wrong key")
        with patch.dict(os.environ, {"OPENAI_API_KEY": "owner", "RELAY_SHARED": "1"}):
            config = dict(model="gpt-6-luna")
            try:
                go(task="test")
            except ValueError as error:
                assert "Enter your OpenAI key" in str(error)
            else:
                raise AssertionError("A public site spent the owner's key")
    server.shutdown()
print("Passed simulated writing, one retry, replies, privacy and key checks.")
