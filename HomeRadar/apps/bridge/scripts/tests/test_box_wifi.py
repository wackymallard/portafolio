"""Tests box-wifi.py against a stand-in Bluetooth service (fake_improv.py).

Needs python3-dbus, python3-gi and dbus-daemon:  python3 scripts/tests/test_box_wifi.py
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
HELPER = os.path.join(HERE, "..", "box-wifi.py")
spec = importlib.util.spec_from_file_location("box_wifi", HELPER)
box_wifi = importlib.util.module_from_spec(spec)
spec.loader.exec_module(box_wifi)

ADDRESS = "A0:B7:65:12:34:58"
WIFI = {"address": ADDRESS, "ssid": "Casa Larga con ñ", "password": "a long enough password"}


class Command(unittest.TestCase):
    def test_the_example_from_the_standard(self):
        # improv-wifi.com/ble: ssid "MyWirelessAP", password "mysecurepassword".
        sent = box_wifi.wifi_command("MyWirelessAP", "mysecurepassword")
        self.assertEqual(sent[:3], bytes([0x01, 0x1E, 0x0C]))
        self.assertEqual(sent[3:15], b"MyWirelessAP")
        self.assertEqual(sent[15], 0x10)
        self.assertEqual(sent[16:32], b"mysecurepassword")
        self.assertEqual(sent[32], sum(sent[:32]) & 0xFF)
        self.assertEqual(len(sent), 33)


class Joining(unittest.TestCase):
    def run_with(self, box, request=WIFI, close_after=None):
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
            env = {**os.environ, "DBUS_SYSTEM_BUS_ADDRESS": daemon.stdout.readline().strip(), "FAKE_BOX": box, "FAKE_ADDRESS": ADDRESS}
            fake = subprocess.Popen([sys.executable, os.path.join(HERE, "fake_improv.py")], env=env, stdout=subprocess.PIPE, text=True)
            try:
                self.assertEqual(fake.stdout.readline().strip(), "up")
                helper = subprocess.Popen([sys.executable, HELPER], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
                helper.stdin.write(json.dumps(request) + "\n")
                helper.stdin.flush()
                asked = []
                if close_after:
                    while not asked or asked[-1] != close_after:
                        asked.append(fake.stdout.readline().strip())
                    helper.stdin.close()
                events = [json.loads(line) for line in helper.stdout]
                self.assertEqual(helper.wait(10), 0)
                helper.stdout.close()
                if not close_after:
                    helper.stdin.close()
            finally:
                fake.terminate()
                asked += fake.communicate()[0].splitlines()
                daemon.terminate()
                daemon.communicate()
        return events, asked

    def test_gives_the_box_its_wifi_and_tidies_up(self):
        events, asked = self.run_with("joins")
        self.assertEqual(events, [{"event": "found"}, {"event": "joined"}])
        self.assertEqual(
            asked,
            [
                "set Powered True", "looking", "stopped looking", "connected",
                "wifi Casa Larga con ñ password 22 characters",
                "forgot /org/bluez/hci0/dev_box", "set Powered False",
            ],
        )

    def test_says_when_the_wifi_is_wrong(self):
        events, asked = self.run_with("bad_wifi")
        self.assertEqual(events, [{"event": "found"}, {"event": "error", "code": "wifi"}])
        self.assertIn("forgot /org/bluez/hci0/dev_box", asked)

    def test_stops_when_told(self):
        events, asked = self.run_with("away", close_after="looking")
        self.assertEqual(events, [])
        self.assertIn("stopped looking", asked)

    def test_nonsense(self):
        events, _ = self.run_with("joins", request={"ssid": "x"})
        self.assertEqual(events, [{"event": "error", "code": "failed"}])


if __name__ == "__main__":
    unittest.main()
