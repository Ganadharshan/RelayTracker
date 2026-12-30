"""Exercise provider calls against a temporary local test server with fictional responses."""

import json, sys, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import patch
import app, models

calls = []


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, result):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())

    def do_GET(self):
        assert self.path == "/v1/models"
        self.respond({"data": [{"id": "sample:1"}]})

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        calls.append(data)
        facts = json.loads(data["messages"][1]["content"])
        answer = (
            {"ready": True}
            if "test" in facts
            else dict(
                lead="Please help with the item below.",
                ask="Could you share an update?",
            )
        )
        if facts.get("style") == "bad":
            answer["ask"] = "Please send an update by Friday."
        self.respond({"choices": [{"message": {"content": json.dumps(answer)}}]})


def run(raw):
    data = app.current(raw, app.empty())
    with HTTPServer(("127.0.0.1", 0), Fixture) as srv:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        endpoint = f"http://127.0.0.1:{srv.server_port}/v1/chat/completions"
        with patch.dict(models.ENDPOINTS, {k: endpoint for k in models.ENDPOINTS}):
            for provider in models.ENDPOINTS:
                p = dict(
                    config=dict(
                        provider=provider, model="sample:1", key="fictional-test-value"
                    ),
                    name="Daniel Cho",
                )
                if provider != "OpenAI":
                    assert models.preview(dict(p, discover=True), data)["names"] == [
                        "sample:1"
                    ]
                assert models.preview(dict(p, test=True), data)["ready"]
                assert (
                    models.preview(dict(p, style="short"), data)["ask"]
                    == "Could you share an update?"
                )
                assert "short" in calls[-1]["messages"][1]["content"]
                assert "Daniel" not in str(calls) and "fictional-test-value" not in str(
                    calls
                )
                try:
                    models.preview(dict(p, style="bad"), data)
                except ValueError as err:
                    assert "checks" in str(err)
                else:
                    raise AssertionError("Unsafe deadline")
        srv.shutdown()
    print("Passed simulated discovery, connection, style, privacy and deadline checks.")


if __name__ == "__main__":
    run(Path(sys.argv[1]).read_bytes())
