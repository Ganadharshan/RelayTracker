"""Start Relay on this computer."""

import argparse
import errno
import os
import socket
import webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path

from engine.server import Api

PUBLIC = Path(__file__).resolve().parent / "public"
FILES = {
    "/": ("index.html", "text/html"),
    "/ui.js": ("ui.js", "text/javascript"),
    "/dashboard.js": ("dashboard.js", "text/javascript"),
    "/scene.js": ("scene.js", "text/javascript"),
    "/studio.js": ("studio.js", "text/javascript"),
    "/design.css": ("design.css", "text/css"),
}


class RelayServer(ThreadingHTTPServer):
    # Windows lets a second program share a busy port, so ask for sole use there.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    @property
    def authority(self):
        return f"127.0.0.1:{self.server_port}"


class Handler(Api):
    def log_message(self, *args):
        pass

    def allowed(self):
        return self.headers.get("Host") == self.server.authority and super().allowed()

    def do_GET(self):
        name, mime = FILES.get(self.path.partition("?")[0], (None, None))
        if not name:
            return self.reply(b"Not found.", "text/plain", 404)
        self.reply((PUBLIC / name).read_bytes(), mime + "; charset=utf-8")


def start_server():
    try:
        return RelayServer(("127.0.0.1", 8765), Handler)
    except OSError as error:
        if error.errno not in (errno.EADDRINUSE, errno.EACCES):
            raise
        print("Port 8765 is busy, so Relay is using another one.", flush=True)
        return RelayServer(("127.0.0.1", 0), Handler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Relay project follow-ups")
    parser.add_argument("--quiet", action="store_true", help="do not open a browser")
    args = parser.parse_args()
    with start_server() as server:
        url = f"http://{server.authority}/"
        print("Open", url, flush=True)
        print("Keep this window open. Press Ctrl+C to stop.", flush=True)
        if not args.quiet:
            webbrowser.open(url, new=2)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
