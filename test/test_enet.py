"""Passerelle simulée en mémoire. Aucun accès réseau, même en cas d'erreur."""

import socket
import struct
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import enet


HOST = "169.254.21.2"


def frame(payload, kind=1, addresses=b"\x12\xf4"):
    return struct.pack(">IH", len(addresses + payload), kind) + addresses + payload


def response(pid, data):
    return frame(bytes([0x41, pid]) + data)


class Wire:
    """TCP simulé avec acquittement, trames accolées et fragments de 2 octets."""

    def __init__(self):
        self.replies = {}
        self.outgoing = []
        self.buffer = bytearray()
        self.closed = False
        self.connected_to = None

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.closed = True

    def settimeout(self, value):
        assert 0 < value <= 2

    def connect(self, address):
        self.connected_to = address

    def sendall(self, request):
        self.outgoing.append(request)
        assert request[:-1] == bytes.fromhex("00 00 00 04 00 01 F4 12 01")
        self.buffer.extend(frame(request[8:], 2, b"\xf4\x12"))
        self.buffer.extend(self.replies[request[-1]])

    def recv(self, size):
        n = min(size, 2)
        chunk = self.buffer[:n]
        del self.buffer[:n]
        return bytes(chunk)

    @property
    def pids(self):
        return [r[-1] for r in self.outgoing]


class ENETTest(unittest.TestCase):
    def setUp(self):
        self.stop = threading.Event()
        self.wire = Wire()
        self.stream = enet.readings(HOST, self.stop)
        socket_patch = patch.object(enet.socket, "socket", return_value=self.wire)
        self.create = socket_patch.start()
        self.addCleanup(socket_patch.stop)
        time_patch = patch.object(enet, "_INTERVAL", 0)
        time_patch.start()
        self.addCleanup(time_patch.stop)
        self.addCleanup(self.stream.close)

    def test_address(self):
        self.assertEqual(enet.validate_host("  " + HOST + " "), HOST)
        for invalid in ("", "169.254.01.4", "169.254.1.1:6801", "localhost",
                        "127.0.0.1", "169.254.0.0", "169.254.255.255",
                        "169.254.169.254", "169.254.1.256", "168.254.0.1",
                        "169.254.3.2/N55", "https://169.254.21.2", "::1", None, 4):
            with self.subTest(host=invalid), self.assertRaises(ValueError):
                next(enet.readings(invalid, self.stop))
        self.create.assert_not_called()

    def test_all_signals(self):
        self.wire.replies = {
            # 05, 0B, 0C, 0D, 0F, 20 puis 33, 40 puis 5C.
            0: response(0, bytes.fromhex("08 3A 00 01")),
            0x20: response(0x20, bytes.fromhex("00 00 20 01")),
            0x40: response(0x40, bytes.fromhex("00 00 00 10")),
            0x05: response(0x05, b"\x82"),
            0x5C: response(0x5C, b"\x93"),
            0x0C: response(0x0C, b"\x0f\xa1"),
            0x0D: response(0x0D, b"\x00"),
            0x0F: response(0x0F, b"\x1c"),
            0x33: response(0x33, b"\x63"),
            0x0B: response(0x0B, b"\x8c"),
        }
        got = {}
        for _ in range(7):
            partial = next(self.stream)
            self.assertEqual(len(partial), 1)
            got.update(partial)
        self.assertEqual(got, {"coolant": 90, "oil": 107, "rpm": 1000.25,
                               "speed": 0, "iat": -12, "ambient": .99, "map": 1.4})
        self.assertEqual(self.wire.connected_to, (HOST, 6801))
        self.assertEqual(self.wire.pids, [0, 0x20, 0x40, 5, 0x5C, 12, 13, 15, 51, 11])
        self.stop.set()
        self.assertEqual(list(self.stream), [])
        self.assertTrue(self.wire.closed)
        self.assertEqual(len(self.wire.outgoing), 10)

    def test_preexisting_stop(self):
        self.stop.set()
        self.assertEqual(list(self.stream), [])
        self.create.assert_not_called()

    def test_match_pid_and_source_skip_pending(self):
        self.wire.replies = {
            0: response(0, b"\x08\x00\x00\x00"),
            5: (frame(b"\x41\x05\x51", addresses=b"\x18\xf4")
                + frame(b"\x41\x05\x52", addresses=b"\x12\xf1")
                + response(0x0D, b"\x53") + frame(b"\x7f\x01\x78")
                + response(5, b"\x54")),
        }
        self.assertEqual(next(self.stream), {"coolant": 44})
        self.assertEqual(self.wire.pids, [0, 5])

    def test_declined_channel_removed(self):
        self.wire.replies = {
            0: response(0, b"\x08\x10\x00\x00"),
            5: frame(b"\x7f\x01\x31"),
            12: response(12, b"\x00\x00"),
        }
        for _ in range(2):
            self.assertEqual(next(self.stream), {"rpm": 0})
        self.assertEqual(self.wire.pids, [0, 5, 12, 12])

    def test_fail_closed(self):
        for bad in (b"", frame(b"", kind=0x40), frame(b"\x7f\x01\x11"),
                    response(0, bytes(4)), response(0, bytes(3)),
                    struct.pack(">IH", 0xFFFFFFFF, 1), frame(b"\x00") * 13):
            with self.subTest(reply=bad):
                wire = Wire()
                wire.replies[0] = bad
                self.create.return_value = wire
                with self.assertRaises(OSError):
                    next(enet.readings(HOST, self.stop))
                self.assertEqual(wire.pids, [0])
                self.assertTrue(wire.closed)

    def test_timeout_without_retry(self):
        self.wire.replies = {0: b""}
        with patch.object(self.wire, "recv", side_effect=socket.timeout()):
            with self.assertRaisesRegex(OSError, "Pas de réponse"):
                next(self.stream)
        self.create.assert_called_once()
        self.assertEqual(self.wire.pids, [0])
        self.assertTrue(self.wire.closed)

    def test_cadence(self):
        self.wire.replies = {0: response(0, b"\x08\x00\x00\x00"),
                             5: response(5, b"\x50")}
        with patch.object(enet, "_INTERVAL", 0.320), \
                patch.object(enet.time, "monotonic", return_value=10.0), \
                patch.object(self.stop, "wait", return_value=False) as waited:
            next(self.stream)
            self.assertEqual(waited.call_count, 2)
            self.assertAlmostEqual(waited.call_args.args[0], .320)


if __name__ == "__main__":
    unittest.main()
