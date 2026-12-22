#!/usr/bin/env python3
"""Passerelle locale entre N55.html et le lecteur ENET. Python 3.9 ou plus."""

import argparse
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
import webbrowser

import enet


_LOCAL = "127.0.0.1"
_HTML = Path(__file__).resolve().with_name("N55.html")
_IDLE = 5.0
_DURATION = 15 * 60
_MAX_AGE = 2.0
_MAX_BODY = 256


class Session:
    """Un seul lecteur à la fois, sans sauvegarde ni reconnexion automatique."""

    def __init__(self):
        self.lock = threading.Lock()
        self.worker = None
        self.stop_event = threading.Event()
        self.stop_event.set()
        self.error = "Lecture ENET inactive."
        self.pending = deque(maxlen=16)

    def start(self, host):
        host = enet.validate_host(host)
        with self.lock:
            if self.worker and self.worker.is_alive():
                return 409, {"error": "Une lecture ENET est déjà active ou en cours d’arrêt."}
            self.stop_event = threading.Event()
            self.pending.clear()
            self.error = None
            self.started = self.last_poll = time.monotonic()
            self.worker = threading.Thread(target=self._collect, args=(host,), daemon=True)
            self.worker.start()
        return 200, {"ok": True}

    def _collect(self, host):
        message = "La lecture ENET est terminée."
        try:
            for row in enet.readings(host, self.stop_event):
                with self.lock:
                    now = time.monotonic()
                    self._expire(now)
                    if self.stop_event.is_set():
                        return
                    self.pending.append((now, row))
        except (ValueError, OSError) as exc:
            message = str(exc) or "Lecture ENET impossible."
        except Exception:
            message = "Erreur inattendue du lecteur ENET. Lecture interrompue."
        finally:
            with self.lock:
                if not self.stop_event.is_set():
                    self._end(message)

    def _end(self, message):
        self.stop_event.set()
        self.pending.clear()
        self.error = message

    def _expire(self, now):
        if self.stop_event.is_set():
            return
        if now - self.started >= _DURATION:
            self._end("Lecture arrêtée après 15 minutes. Relance-la à l’arrêt si nécessaire.")
        elif now - self.last_poll >= _IDLE:
            self._end("Lecture arrêtée après 5 secondes sans réponse du tableau de bord.")

    def check_deadline(self):
        with self.lock:
            self._expire(time.monotonic())

    def poll(self):
        with self.lock:
            now = time.monotonic()
            self._expire(now)
            if self.stop_event.is_set():
                return 409, {"error": self.error}
            self.last_poll = now
            rows = [row for at, row in self.pending if now - at < _MAX_AGE]
            self.pending.clear()
            return 200, {"rows": rows}

    def stop(self):
        with self.lock:
            self._end("Lecture ENET arrêtée.")
        return 200, {"ok": True}


class DashboardServer(ThreadingHTTPServer):
    """L’interface est toujours la boucle locale IPv4, y compris avec --port."""

    def __init__(self, port=0):
        if _HTML.is_symlink():
            raise OSError("N55.html doit être un fichier normal.")
        self.html = _HTML.read_bytes()
        self.session = Session()
        super().__init__((_LOCAL, port), Handler)
        self.host = f"{_LOCAL}:{self.server_port}" if self.server_port != 80 else _LOCAL
        self.origin = "http://" + self.host

    def service_actions(self):
        # Fonctionne même si l’onglet disparaît en pleine requête.
        self.session.check_deadline()

    def server_close(self):
        self.session.stop()
        super().server_close()


class Handler(BaseHTTPRequestHandler):
    timeout = 3
    server_version = "N55"
    sys_version = ""

    def log_message(self, *args):
        pass

    def _respond(self, status, data, mime="application/json"):
        if mime == "application/json":
            data = json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'unsafe-inline'; "
                         "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; "
                         "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        try:
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            pass

    def _allowed(self, post=False):
        origins = self.headers.get_all("Origin", [])
        if self.headers.get_all("Host", []) != [self.server.host]:
            return False
        if (post or origins) and origins != [self.server.origin]:
            return False
        return not post or self.headers.get_all("X-N55", []) == ["1"]

    def do_GET(self):
        if not self._allowed():
            return self._respond(403, {"error": "Accès local uniquement."})
        if self.path not in ("/", "/N55.html"):
            return self._respond(404, {"error": "Page inconnue."})
        self._respond(200, self.server.html, "text/html")

    def do_POST(self):
        if not self._allowed(post=True):
            return self._respond(403, {"error": "Requête locale non autorisée."})
        if self.path not in ("/start", "/poll", "/stop"):
            return self._respond(404, {"error": "Commande inconnue."})
        if (self.headers.get_content_type() != "application/json"
                or len(self.headers.get_all("Content-Type", [])) != 1
                or "Transfer-Encoding" in self.headers):
            return self._respond(415, {"error": "Seul le format JSON est accepté."})
        size = self.headers.get("Content-Length", "")
        if (len(self.headers.get_all("Content-Length", [])) != 1
                or not size.isascii() or not size.isdigit() or len(size) > 3
                or not 1 <= int(size) <= _MAX_BODY):
            return self._respond(400, {"error": "Taille de la requête invalide."})
        try:
            raw = self.rfile.read(int(size))
            if len(raw) != int(size):
                raise ValueError()
            body = json.loads(raw.decode("utf-8"))
            expected = {"host"} if self.path == "/start" else set()
            if not isinstance(body, dict) or set(body) != expected:
                raise ValueError()
        except (ValueError, OSError):
            return self._respond(400, {"error": "Corps de la requête invalide."})

        session = self.server.session
        if self.path == "/start":
            try:
                result = session.start(body["host"])
            except ValueError as exc:
                return self._respond(400, {"error": str(exc)})
        elif self.path == "/poll":
            result = session.poll()
        else:
            result = session.stop()
        self._respond(*result)


def main():
    parser = argparse.ArgumentParser(description="Tableau de bord local N55")
    parser.add_argument("--no-browser", action="store_true", help="ne pas ouvrir le navigateur")
    parser.add_argument("--port", type=int, default=0, help="port local (0 = automatique)")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Le port doit être compris entre 0 et 65535.")
    try:
        server = DashboardServer(args.port)
    except FileNotFoundError:
        parser.error("N55.html est introuvable. Décompresse tout le dossier avant le lancement.")
    except OSError as exc:
        parser.error(f"Ouverture du serveur local impossible ({exc}).")
    with server:
        url = server.origin + "/"
        print(f"Tableau de bord local  {url}", flush=True)
        print("Garde cette fenêtre ouverte. Ctrl+C pour quitter.", flush=True)
        if not args.no_browser:
            threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        try:
            server.serve_forever(poll_interval=0.1)
        except KeyboardInterrupt:
            print("\nArrêt du tableau de bord.")


if __name__ == "__main__":
    main()
