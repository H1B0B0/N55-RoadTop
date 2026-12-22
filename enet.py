"""Lecture expérimentale du DME sur une adresse ENET locale connue.

HSFZ est le transport. Le seul service émis est OBD 01 (données courantes).
La prise en charge de ce service par la passerelle et le DME reste à vérifier
sur chaque voiture. Aucun repli sur des identifiants constructeur supposés.

Références de format
https://scapy.readthedocs.io/en/latest/api/scapy.contrib.automotive.bmw.hsfz.html
https://www.scandoc.org/fr/develop/elm327_hsfz.html
https://github.com/CallMeLewis/EntryNav-Apps/blob/main/docs/SIGNALS.md
https://www.csselectronics.com/pages/obd2-pid-table-on-board-diagnostics-j1979
"""

import ipaddress
import socket
import struct
import threading
import time
from typing import Dict, Iterator, Optional


_INTERVAL = 0.320
_TIMEOUT = 1.0
_PAGES = (0x00, 0x20, 0x40)

# PID -> clé, octets, diviseur, décalage. Pressions en bar absolu.
_SIGNALS = {
    0x05: ("coolant", 1, 1, -40),
    0x5C: ("oil", 1, 1, -40),
    0x0C: ("rpm", 2, 4, 0),
    0x0D: ("speed", 1, 1, 0),
    0x0F: ("iat", 1, 1, -40),
    0x33: ("ambient", 1, 100, 0),
    0x0B: ("map", 1, 100, 0),
}
# Trames fermées. Aucune adresse de calculateur ni commande saisie par le client.
# Taille après le champ type, type données, testeur, DME, service, PID.
_REQUESTS = {
    pid: struct.pack(">IHBBBB", 4, 1, 0xF4, 0x12, 0x01, pid)
    for pid in (*_PAGES, *_SIGNALS)
}


def validate_host(host: str) -> str:
    """Accepte uniquement une adresse IPv4 décimale du lien ENET direct."""
    message = "Indique l’adresse IPv4 de la passerelle ENET (169.254.x.x), sans port."
    if not isinstance(host, str):
        raise ValueError(message)
    host = host.strip()
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        raise ValueError(message) from None
    if (str(address) != host or not address.is_link_local
            or host in ("169.254.0.0", "169.254.255.255", "169.254.169.254")):
        raise ValueError(message)
    return host


class _Stopped(Exception):
    """Arrêt local pendant la réception d'une trame fragmentée."""


class _ENETError(OSError):
    """Erreur de lecture dont le texte peut être présenté à l’utilisateur."""


def _receive(sock: socket.socket, size: int, deadline: float,
             stop: threading.Event) -> bytes:
    data = bytearray()
    while len(data) < size:
        if stop.is_set():
            raise _Stopped()
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise socket.timeout()
        sock.settimeout(remaining)
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise _ENETError("La passerelle ENET a fermé la connexion.")
        data.extend(chunk)
    return bytes(data)


def _read_pid(sock: socket.socket, pid: int, stop: threading.Event) -> Optional[bytes]:
    """Attend la réponse exacte, avec délai global incluant les acquittements."""
    deadline = time.monotonic() + _TIMEOUT
    sock.settimeout(_TIMEOUT)
    sock.sendall(_REQUESTS[pid])
    expected = 4 if pid in _PAGES else _SIGNALS[pid][1]
    for _ in range(12):
        size, kind = struct.unpack(">IH", _receive(sock, 6, deadline, stop))
        if size > 4096:
            raise _ENETError("Taille de trame ENET inattendue.")
        if kind >= 0x40:
            raise _ENETError(f"La passerelle a refusé la lecture ENET (code {kind:04X}).")
        body = _receive(sock, size, deadline, stop)
        # Un acquittement de transport ou un autre émetteur ne fournit pas de mesure.
        if kind != 1 or body[:2] != b"\x12\xf4":
            continue
        reply = body[2:]
        if len(reply) == 3 and reply[:2] == b"\x7f\x01":
            if reply[2] == 0x78:  # En cours. Ne pas répéter la demande.
                continue
            if reply[2] in (0x12, 0x31) and pid != 0:
                return None  # PID refusé. Ne plus le lire dans cette session.
            raise _ENETError(f"Le calculateur a refusé le mode OBD 01 (code {reply[2]:02X}).")
        if reply[:2] != bytes((0x41, pid)):
            continue
        if len(reply) != 2 + expected:
            raise _ENETError(f"Longueur de mesure inattendue pour le PID {pid:02X}.")
        return reply[2:]
    raise _ENETError("Aucune réponse du calculateur correspondant à la demande.")


def readings(host: str, stop: threading.Event) -> Iterator[Dict[str, float]]:
    """Une mesure par réponse. Appeler close() en cas d'abandon de l'itération.

    Arrêt sans reconnexion sur erreur de transport. Les canaux non pris en
    charge ne produisent aucune valeur. La couche d'affichage gère l'expiration.
    """
    host = validate_host(host)
    if stop.is_set():
        return
    connected = False
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(2.0)
            sock.connect((host, 6801))
            connected = True
            next_query = 0.0

            def read(pid: int) -> Optional[bytes]:
                nonlocal next_query
                if stop.wait(max(0.0, next_query - time.monotonic())) or stop.is_set():
                    raise _Stopped()
                next_query = time.monotonic() + _INTERVAL
                return _read_pid(sock, pid, stop)

            supported = set()
            for base in _PAGES:
                if base and base not in supported:
                    break
                raw = read(base)
                if raw is None:
                    break
                mask = int.from_bytes(raw, "big")
                # Le bit de poids fort correspond au premier PID de la page.
                supported.update(base + i for i in range(1, 33) if mask & (1 << (32 - i)))

            active = [p for p in _SIGNALS if p in supported]
            while active:
                for pid in active.copy():
                    raw = read(pid)
                    if stop.is_set():
                        return
                    if raw is None:
                        active.remove(pid)
                        continue
                    key, _, divisor, offset = _SIGNALS[pid]
                    yield {key: int.from_bytes(raw, "big") / divisor + offset}
            raise _ENETError("Aucune des mesures demandées n’est disponible en mode OBD 01 via ENET.")
    except _Stopped:
        return
    except OSError as exc:
        if stop.is_set():
            return
        if isinstance(exc, _ENETError):
            raise
        if not connected:
            raise _ENETError("Connexion ENET impossible. Vérifie le câble, le contact et l’adresse de la passerelle.") from exc
        if isinstance(exc, (socket.timeout, TimeoutError)):
            raise _ENETError("Pas de réponse du calculateur à temps. Le mode OBD 01 via ENET peut être indisponible.") from exc
        raise _ENETError("Connexion ENET interrompue. Vérifie le câble et le contact.") from exc
