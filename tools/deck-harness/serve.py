#!/usr/bin/env python3
"""Static server for the harness: like `python3 -m http.server`, but tells the browser not to cache,
so every run tests the files on disk (some pages link CSS/JS without a ?v= cache-buster).

  serve.py <port> <directory>
"""
import functools
import http.server
import sys


class NoStore(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


port, directory = int(sys.argv[1]), sys.argv[2]
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(NoStore, directory=directory)).serve_forever()
