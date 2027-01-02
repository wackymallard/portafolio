"""Tests kit/make-box.py with a made-up program file; no ESP32 needed.

Needs esp-idf-nvs-partition-gen and segno:  python3 esphome/tests/test_make_box.py
"""
import argparse
import importlib.util
import json
import os
import pathlib
import stat
import struct
import sys
import tempfile
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("make_box", HERE.parent / "kit" / "make-box.py")
make_box = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_box)

KEY = bytes(range(32))
MAC = "A0B765123456"


def program(chip=0, words=(b"homeradar.kit_box", b"1.1.0")):
    header = bytearray(24)
    header[0] = 0xE9
    struct.pack_into("<H", header, 12, chip)
    return bytes(header) + b"".join(w + b"\0" for w in words)


def factory():
    """Laid out as ESPHome does for a 4 MB ESP32."""
    image = bytearray(b"\xff" * 0x20000)
    image[0x1000:0x1000 + 24] = program()[:24]
    rows = [(1, 0, 0x9000, 0x2000), (1, 1, 0xB000, 0x1000), (0, 16, 0x10000, 0x1C0000), (1, 2, 0xC000, 0x3000)]
    for n, (kind, subtype, start, size) in enumerate(rows):
        struct.pack_into("<HBBII16sI", image, 0x8000 + 32 * n, 0x50AA, kind, subtype, start, size, b"x", 0)
    image[0x10000:0x10000 + 24] = program()[:24]
    return bytes(image)


class Making(unittest.TestCase):
    def test_changes_only_the_storage_and_puts_the_key_there(self):
        before = factory()
        after = make_box.with_key(before, KEY)
        self.assertEqual(len(after), len(before))
        self.assertEqual(after[:0xC000], before[:0xC000])
        self.assertEqual(after[0xF000:], before[0xF000:])
        storage = after[0xC000:0xF000]
        self.assertEqual(storage.count(KEY), 1)
        self.assertIn(b"88491486\0", storage)
        self.assertIn(b"esphome\0", storage)

    def test_refuses_the_wrong_file(self):
        for wrong in (b"", program(), b"\0" * 0x20000, factory()[:0xD000]):
            with self.assertRaises(make_box.Problem):
                make_box.with_key(wrong, KEY)

    def test_sticker(self):
        self.assertEqual(make_box.sticker_link(MAC, KEY), "homeradar://box?v=1&m=A0B765123456&k=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8")
        with tempfile.TemporaryDirectory() as folder:
            path = make_box.save_sticker(MAC, KEY, pathlib.Path(folder, "stickers"))
            self.assertIn("Room Box 123456", path.read_text(encoding="utf-8"))
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)

    def test_programs_a_box(self):
        """The whole command, with esptool stood in for."""
        calls = []
        port = types.SimpleNamespace(close=lambda: calls.append("close"))
        esp = types.SimpleNamespace(CHIP_NAME="ESP32", read_mac=lambda: bytes.fromhex(MAC), _port=port)
        step = lambda name: lambda _esp, *rest, **_kw: calls.append((name, *rest))
        fake = types.SimpleNamespace(
            FatalError=RuntimeError, get_port_list=lambda: ["/dev/ttyUSB0"], detect_chip=lambda _port: esp, run_stub=lambda e: e,
            attach_flash=step("attach"), erase_flash=step("erase"), write_flash=step("write"), verify_flash=step("verify"), reset_chip=step("reset"),
        )
        real = sys.modules.get("esptool")
        sys.modules["esptool"] = fake
        try:
            with tempfile.TemporaryDirectory() as folder:
                file = pathlib.Path(folder, "firmware.factory.bin")
                file.write_bytes(factory())
                make_box.make(argparse.Namespace(program=file, port=None, stickers=pathlib.Path(folder)))
                self.assertTrue(pathlib.Path(folder, f"{MAC}.svg").exists())
        finally:
            sys.modules.pop("esptool")
            if real:
                sys.modules["esptool"] = real
        self.assertEqual([c[0] if isinstance(c, tuple) else c for c in calls], ["attach", "erase", "write", "verify", "reset", "close"])
        self.assertEqual(calls[2][1], calls[3][1])

    def test_packs_an_update(self):
        with tempfile.TemporaryDirectory() as folder:
            file, out = pathlib.Path(folder, "firmware.ota.bin"), pathlib.Path(folder, "out")
            file.write_bytes(program())
            make_box.pack(argparse.Namespace(program=file, version="1.1.0", out=out))
            about = json.loads((out / "room-box.json").read_text(encoding="utf-8"))
            self.assertEqual((about["project"], about["version"], about["file"]), ("homeradar.kit_box", "1.1.0", "room-box.bin"))
            for wrong in (program(chip=9), program(words=(b"homeradar.room_box", b"1.1.0")), program(words=(b"homeradar.kit_box", b"1.0.0"))):
                file.write_bytes(wrong)
                with self.assertRaises(make_box.Problem):
                    make_box.pack(argparse.Namespace(program=file, version="1.1.0", out=out))


if __name__ == "__main__":
    unittest.main()
