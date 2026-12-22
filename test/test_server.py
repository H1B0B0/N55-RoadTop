"""Requêtes HTTP sur la seule boucle locale. Lecteur ENET toujours simulé."""

import http.client
import json
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


HOST = {"host": "169.254.21.2"}


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.ready = threading.Event()
        self.done = threading.Event()
        self.samples = [{"coolant": 71.0}, {"oil": 65.0}]

        def fake_readings(host, stop):
            yield from self.samples
            self.ready.set()
            stop.wait(3.0)
            self.done.set()

        fake = patch.object(server.enet, "readings", side_effect=fake_readings)
        self.reader = fake.start()
        self.addCleanup(fake.stop)
        with patch.object(server, "_HTML") as html:
            html.is_symlink.return_value = False
            html.read_bytes.return_value = b"<!doctype html><title>N55</title>"
            self.app = server.DashboardServer()
        self.thread = threading.Thread(target=self.app.serve_forever, args=(.01,), daemon=True)
        self.thread.start()
        self.addCleanup(self.app.server_close)
        self.addCleanup(self.app.shutdown)

    def ask(self, path, body=None, headers=None, method="POST"):
        req = http.client.HTTPConnection(*self.app.server_address, timeout=2)
        default = {"Origin": self.app.origin, "Content-Type": "application/json", "X-N55": "1"}
        if headers:
            default.update(headers)
        if method == "GET":
            default = (headers or {}).copy()
        values = {k: v for k, v in default.items() if v is not None}
        if method == "POST" and not isinstance(body, bytes):
            body = json.dumps({} if body is None else body).encode("utf-8")
        try:
            req.request(method, path, body=body, headers=values)
            reply = req.getresponse()
            data = reply.read()
            self.assertIsNone(reply.getheader("Access-Control-Allow-Origin"))
            self.assertEqual(reply.getheader("Cache-Control"), "no-store")
            if reply.getheader("Content-Type").startswith("application/json"):
                data = json.loads(data)
            return reply.status, data
        finally:
            req.close()

    def start_stream(self):
        self.assertEqual(self.ask("/start", HOST), (200, {"ok": True}))
        self.assertTrue(self.ready.wait(1))

    def test_only_dashboard_and_loopback(self):
        self.assertEqual(self.app.server_address[0], "127.0.0.1")
        for path in ("/", "/N55.html"):
            self.assertEqual(self.ask(path, method="GET"), (200, self.app.html))
        for path in ("/enet.py", "/Demarrer.command", "/start", "/../server.py", "/?file=x"):
            self.assertEqual(self.ask(path, method="GET")[0], 404)
        self.assertEqual(self.ask("/", headers={"Host": "invalid.local"}, method="GET")[0], 403)
        self.reader.assert_not_called()

    def test_header_checks(self):
        for headers in ({"Host": "example.org"}, {"Origin": "https://example.org"},
                        {"Origin": "null"}, {"Origin": None}, {"X-N55": None},
                        {"X-N55": "0"}, {"Origin": "http://localhost"}):
            with self.subTest(headers=headers):
                self.assertEqual(self.ask("/start", HOST, headers)[0], 403)
        self.assertEqual(self.ask("/start", HOST, {"Content-Type": "text/plain"})[0], 415)
        self.reader.assert_not_called()

    def test_strict_json(self):
        for value in (b"", b"invalid", b"\xe9", b" " * 257, {"host": 42}, {"host": "::1"},
                      {"host": "127.0.0.1"}, {"host": "example.org"}, {"host": []},
                      {**HOST, "port": 6801}, {"command": "custom"}, [], True):
            with self.subTest(value=value):
                self.assertEqual(self.ask("/start", value)[0], 400)
        self.assertEqual(self.ask("/poll", {"host": "anything"})[0], 400)
        self.assertEqual(self.ask("/unknown")[0], 404)
        self.reader.assert_not_called()

    def test_lifecycle_and_drain(self):
        self.assertEqual(self.ask("/poll")[0], 409)
        self.start_stream()
        self.assertEqual(self.ask("/start", HOST)[0], 409)
        self.reader.assert_called_once_with(HOST["host"], self.app.session.stop_event)
        self.assertEqual(self.ask("/poll"), (200, {"rows": self.samples}))
        self.assertEqual(self.ask("/poll"), (200, {"rows": []}))
        self.assertEqual(self.ask("/stop"), (200, {"ok": True}))
        self.assertTrue(self.done.wait(1))
        self.assertEqual(self.ask("/stop"), (200, {"ok": True}))
        self.assertEqual(self.ask("/poll")[0], 409)

    def test_buffer_bounded_and_fresh(self):
        self.samples = [{"rpm": n} for n in range(50)]
        self.start_stream()
        session = self.app.session
        with session.lock:
            self.assertEqual(len(session.pending), 16)
            at, row = session.pending.popleft()
            session.pending.appendleft((at - 3.0, row))
        self.assertEqual(self.ask("/poll"), (200, {"rows": self.samples[-15:]}))

    def test_timeout_without_any_poll(self):
        self.start_stream()
        session = self.app.session
        with session.lock:
            session.last_poll -= 5.01
        self.assertTrue(self.done.wait(1))
        self.assertIn("5 secondes", self.ask("/poll")[1]["error"])
        self.assertFalse(session.pending)

    def test_duration_limit_even_with_polling(self):
        self.start_stream()
        session = self.app.session
        with session.lock:
            session.started -= 900.01
        self.assertTrue(self.done.wait(1))
        self.assertIn("15 minutes", self.ask("/poll")[1]["error"])
        self.assertFalse(session.pending)

    def test_read_error_and_manual_restart(self):
        self.reader.side_effect = OSError("Passerelle indisponible.")
        self.assertEqual(self.ask("/start", HOST)[0], 200)
        self.app.session.worker.join(1)
        self.assertEqual(self.ask("/poll"), (409, {"error": "Passerelle indisponible."}))
        self.reader.assert_called_once()
        self.assertEqual(self.ask("/start", HOST)[0], 200)
        self.app.session.worker.join(1)
        self.assertEqual(self.reader.call_count, 2)


if __name__ == "__main__":
    unittest.main()
