"""The one endpoint the pages talk to."""

import json
from http.server import BaseHTTPRequestHandler

from .core import handle

# Room for a 3 MB workbook, which grows by a third in transit.
LIMIT = 4_400_000


class Api(BaseHTTPRequestHandler):
    def allowed(self):
        origin = self.headers.get("Origin")
        host = self.headers.get("Host")
        return self.headers.get("X-Relay") == "3" and (
            origin is None or origin.partition("://")[2] == host
        )

    def reply(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path.partition("?")[0].rstrip("/") not in ("/api", "/api/index"):
            return self.reply(b"Not found.", "text/plain", 404)
        if not self.allowed():
            return self.reply(b"Open Relay in its own tab.", "text/plain", 403)
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 < size <= LIMIT:
                raise ValueError("Use a workbook under 3 MB.")
            result = handle(json.loads(self.rfile.read(size)))
            if isinstance(result, bytes):
                self.reply(
                    result,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            else:
                self.reply(json.dumps(result).encode(), "application/json")
        except ValueError as error:
            self.reply(str(error).encode(), "text/plain; charset=utf-8", 400)
        except Exception:
            self.reply(
                b"Relay could not read that. Choose an .xlsx file with Register, Contacts and Settings tabs.",
                "text/plain; charset=utf-8",
                400,
            )
