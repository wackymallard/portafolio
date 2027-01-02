"""Tests phone-key.py against a stand-in Bluetooth service (fake_bluez.py).

Needs python3-dbus, python3-gi and dbus-daemon:  python3 scripts/tests/test_phone_key.py
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
HELPER = os.path.join(HERE, "..", "phone-key.py")
spec = importlib.util.spec_from_file_location("phone_key", HELPER)
phone_key = importlib.util.module_from_spec(spec)
spec.loader.exec_module(phone_key)

# Bluetooth Core spec, Vol 3 Part H, appendix D.7.
KEY = "ec0234a357c8ad05341010a60a397d9b"
ADDRESS = "70:81:94:0D:FB:AA"


def info(key):
    return "[General]\nName=x\n\n[IdentityResolvingKey]\nKey=%s\n" % key


class Keys(unittest.TestCase):
    def test_aes_standard_example(self):
        key = bytes(range(16))
        block = bytes.fromhex("00112233445566778899aabbccddeeff")
        self.assertEqual(phone_key.aes128(key, block).hex(), "69c4e0d86a7b0430d8cdb78070b4c55a")

    def test_recognises_an_address(self):
        self.assertTrue(phone_key.made_with(bytes.fromhex(KEY), ADDRESS))
        self.assertFalse(phone_key.made_with(bytes.fromhex(KEY)[::-1], ADDRESS))
        self.assertFalse(phone_key.made_with(bytes.fromhex(KEY), "3C:22:FB:00:00:02"))

    def test_finds_the_right_way_round(self):
        backwards = bytes.fromhex(KEY)[::-1].hex().upper()
        self.assertEqual(phone_key.key_from_info(info(backwards), [ADDRESS]), KEY)
        self.assertEqual(phone_key.key_from_info(info(KEY), [ADDRESS]), KEY)
        self.assertEqual(phone_key.key_from_info(info(backwards), []), KEY)

    def test_no_key(self):
        for text in ("", "[General]\nName=x\n", info("00" * 16), info("zz"), info("aabb")):
            self.assertIsNone(phone_key.key_from_info(text, []))


class Pairing(unittest.TestCase):
    def run_with(self, phone, close_input=False):
        with tempfile.TemporaryDirectory() as folder:
            config = os.path.join(folder, "bus.conf")
            with open(config, "w", encoding="utf-8") as file:
                file.write(
                    '<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" '
                    '"http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd"><busconfig>'
                    "<type>system</type><listen>unix:tmpdir=%s</listen><policy context=\"default\">"
                    '<allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/><allow user="*"/>'
                    "</policy></busconfig>" % folder
                )
            daemon = subprocess.Popen(["dbus-daemon", "--config-file", config, "--nofork", "--print-address=1"], stdout=subprocess.PIPE, text=True)
            env = {**os.environ, "DBUS_SYSTEM_BUS_ADDRESS": daemon.stdout.readline().strip(), "HOMERADAR_BLUETOOTH_DIR": folder, "FAKE_PHONE": phone}
            fake = subprocess.Popen([sys.executable, os.path.join(HERE, "fake_bluez.py")], env=env, stdout=subprocess.PIPE, text=True)
            try:
                self.assertEqual(fake.stdout.readline().strip(), "up")
                helper = subprocess.Popen([sys.executable, HELPER], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
                events = [json.loads(helper.stdout.readline())]
                if close_input:
                    helper.stdin.close()
                events += [json.loads(line) for line in helper.stdout]
                self.assertEqual(helper.wait(10), 0)
                helper.stdout.close()
                if not close_input:
                    helper.stdin.close()
            finally:
                fake.terminate()
                asked = fake.communicate()[0].splitlines()
                daemon.terminate()
                daemon.communicate()
            return events, asked

    def check_ready(self, events, asked):
        self.assertEqual(events[0]["event"], "ready")
        self.assertRegex(events[0]["name"], r"^HomeRadar \d{4}$")
        self.assertIn("agent NoInputNoOutput", asked)
        self.assertIn("application 3 encrypted", asked)
        self.assertIn("advertising HomeRadar 0000180d", asked)
        # Everything is put back.
        for line in ("advertising gone", "application gone", "agent gone", "set Pairable False"):
            self.assertIn(line, asked)

    def test_a_phone_pairs(self):
        events, asked = self.run_with("pairs")
        self.check_ready(events, asked)
        self.assertEqual(events[1:], [{"event": "key", "irk": KEY}])
        self.assertIn("forgot /org/bluez/hci0/dev_phone", asked)

    def test_a_phone_without_a_key(self):
        events, asked = self.run_with("no_key")
        self.check_ready(events, asked)
        self.assertEqual(events[1:], [{"event": "error", "code": "no_key"}])
        self.assertIn("forgot /org/bluez/hci0/dev_phone", asked)

    def test_cancelled(self):
        events, asked = self.run_with("never", close_input=True)
        self.check_ready(events, asked)
        self.assertEqual(events[1:], [])


if __name__ == "__main__":
    unittest.main()
