"""The card's own program, without a Raspberry Pi: a folder stands in for its disk,
and small scripts for nmcli, systemctl and friends. python3 -m unittest discover kit/card/tests"""
import functools
import http.server
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import tempfile
import threading
import unittest
from unittest import mock

CARD = pathlib.Path(__file__).parent.parent


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ROOT = tempfile.TemporaryDirectory()
os.environ["HOMERADAR_ROOT"] = ROOT.name
hs = load(CARD / "layer/homeradar-kit.d/customize.overlay/usr/lib/homeradar/homeradar-system.py", "homeradar_system")
make = load(CARD / "make-card.py", "make_card")
packer = load(CARD / "pack-update.py", "pack_update")


class Fresh(unittest.TestCase):
    def setUp(self):
        subprocess.run(["find", ROOT.name, "-mindepth", "1", "-delete"], check=True)
        for folder in ("bootfs", "etc/homeradar", "etc/NetworkManager/system-connections", "proc/device-tree/chosen/bootloader", "dev/disk/by-slot/other", "dev/disk/by-slot/active"):
            (hs.ROOT / folder).mkdir(parents=True)
        self.kit = make.new_kit()
        self.ran = []
        self.answers = {}
        patch = mock.patch.object(hs, "run", self.run_command)
        patch.start()
        self.addCleanup(patch.stop)
        patch = mock.patch.object(hs, "log", lambda text: None)
        patch.start()
        self.addCleanup(patch.stop)

    def run_command(self, *command, timeout=60):
        if command[0] == "openssl":
            done = subprocess.run(command, capture_output=True)
            return done.returncode, ""
        line = " ".join(command)
        self.ran.append(line)
        for start, answer in self.answers.items():
            if line.startswith(start):
                return answer() if callable(answer) else answer
        return 0, ""

    def prepared(self):
        hs.CARD_KIT.write_text(json.dumps(self.kit))
        hs.prepare()

    def store(self):
        return json.loads(hs.BRIDGE_STORE.read_text())


class Kit(Fresh):
    def test_takes_in_its_setup_code_once(self):
        self.prepared()
        self.assertFalse(hs.CARD_KIT.exists())
        self.assertEqual(hs.KIT.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.store(), {"version": 1, "bridgeId": self.kit["id"], "people": [], "devices": [], "setupSecret": self.kit["setup"]})
        self.assertEqual((hs.ROOT / "etc/hostname").read_text().strip(), self.kit["name"])
        other = make.new_kit()
        hs.CARD_KIT.write_text(json.dumps(other))
        hs.prepare()
        self.assertEqual(hs.read_kit(), self.kit)

    def test_a_used_code_stays_used(self):
        self.prepared()
        store = self.store()
        del store["setupSecret"]
        store["devices"] = [{"id": "a", "owner": True, "pairedAt": 1}]
        hs.save_store(store)
        hs.prepare()
        self.assertNotIn("setupSecret", self.store())

    def test_damaged_data_starts_over(self):
        self.prepared()
        hs.BRIDGE_STORE.write_text("{half")
        hs.prepare()
        self.assertEqual(self.store()["setupSecret"], self.kit["setup"])
        self.assertTrue(hs.BRIDGE_STORE.with_name("bridge.json.damaged").exists())

    def test_damaged_or_missing_setup_file(self):
        hs.prepare()
        hs.CARD_KIT.write_text(json.dumps({**self.kit, "name": "x; reboot"}))
        hs.prepare()
        self.assertIsNone(hs.read_kit())

    def used(self):
        self.prepared()
        store = self.store()
        del store["setupSecret"]
        store.update(devices=[{"id": "a", "owner": True, "pairedAt": 1}], boxes=[{"id": "b"}], people=[{"id": "p"}])
        hs.save_store(store)
        (hs.BRIDGE_DATA / "history").mkdir()
        (hs.BRIDGE_DATA / "history/2027-01-01.jsonl").write_text("{}")
        (hs.BRIDGE_DATA / "plan.json").write_text("{}")

    def test_forgets_phones(self):
        self.used()
        hs.reset(False)
        store = self.store()
        self.assertEqual((store["devices"], store["boxes"], store["people"], store["setupSecret"]), ([], [{"id": "b"}], [{"id": "p"}], self.kit["setup"]))
        self.assertFalse((hs.BRIDGE_DATA / "history").exists())
        self.assertTrue((hs.BRIDGE_DATA / "plan.json").exists())
        self.assertEqual(self.ran, [f"systemctl stop {hs.BRIDGE_UNIT}", f"systemctl start {hs.BRIDGE_UNIT}"])

    def test_erases_everything(self):
        self.used()
        hs.reset(True)
        self.assertEqual([p.name for p in hs.BRIDGE_DATA.iterdir()], ["bridge.json"])
        self.assertEqual(self.store(), {"version": 1, "bridgeId": self.kit["id"], "people": [], "devices": [], "setupSecret": self.kit["setup"]})

    def test_presses(self):
        for count, meaning in {1: "off", 2: None, 4: None, 5: "phones", 7: "phones", 8: None, 10: "everything", 14: "everything"}.items():
            presses = hs.Presses()
            for n in range(count):
                self.assertIsNone(presses.settled(n * 0.4))
                presses.press(n * 0.4)
            end = (count - 1) * 0.4
            self.assertIsNone(presses.settled(end + 1))
            self.assertEqual(presses.settled(end + 1.6), meaning, count)
            self.assertIsNone(presses.settled(end + 5))


class Wifi(Fresh):
    """A made-up radio: what nmcli would do."""

    def setUp(self):
        super().setUp()
        self.now = 1000.0
        self.up = None  # the connection that's on
        self.cable = False
        self.here = {"Casa": "the right password"}
        self.visitors = False
        self.answers = {
            "nmcli -t -f DEVICE": self.devices,
            "nmcli -t -f SSID": lambda: (0, "Casa:82:WPA2\nCasa:40:WPA2\nCaf\\:é\\\\1:60:\nWork:70:WPA2 802.1X\n:50:WPA2\nHomeRadar abcde:90:WPA2\n"),
            f"nmcli --wait 20 connection up {hs.OWN_WIFI}": lambda: self.turn_on(hs.OWN_WIFI),
            f"nmcli --wait 45 connection up {hs.HOME_WIFI}": self.try_home,
            f"nmcli connection down {hs.OWN_WIFI}": lambda: self.turn_on(None),
            "iw dev": lambda: (0, "Station aa:bb" if self.visitors else ""),
        }
        self.net = hs.Network(self.kit, clock=lambda: self.now)

    def turn_on(self, name):
        self.up = name
        return 0, ""

    def devices(self):
        return 0, f"eth0:ethernet:{'connected:Wired' if self.cable else 'unavailable:'}\nwlan0:wifi:{'connected:' + self.up if self.up else 'disconnected:'}\nlo:loopback:connected (externally):lo\n"

    def try_home(self):
        text = (hs.CONNECTIONS / f"{hs.HOME_WIFI}.nmconnection").read_text()
        ssid, psk = self.net.saved_name(), re.search(r"^psk=(.*)$", text, re.M)
        if ssid not in self.here:
            return 10, "Error: Connection activation failed: The Wi-Fi network could not be found"
        if not psk or psk[1] != self.here[ssid]:
            return 4, "Error: Connection activation failed: Secrets were required, but not provided"
        return self.turn_on(hs.HOME_WIFI)

    def steps(self, seconds):
        for _ in range(int(seconds / 4)):
            self.now += 4
            self.net.step()

    def test_puts_up_its_own_wifi_then_joins_yours(self):
        self.steps(12)
        self.assertEqual(self.net.mode, "offline")
        self.steps(16)
        self.assertEqual(self.net.mode, "own")
        self.assertEqual(self.net.status()["networks"], [{"ssid": "Casa", "signal": 82, "secure": True}, {"ssid": "Caf:é\\1", "signal": 60, "secure": False}])
        own = (hs.CONNECTIONS / f"{hs.OWN_WIFI}.nmconnection")
        self.assertEqual(own.stat().st_mode & 0o777, 0o600)
        self.assertIn(f"psk={self.kit['password']}", own.read_text())
        self.net.join("Casa", "wrong password")
        with self.assertRaises(hs.Problem):
            self.net.join("Casa", "again")
        self.assertEqual(self.net.status()["join"]["stage"], "joining")
        self.steps(4)
        self.assertEqual(self.net.mode, "own")
        self.assertIn("password looks wrong", self.net.status()["join"]["message"])
        self.assertFalse((hs.CONNECTIONS / f"{hs.HOME_WIFI}.nmconnection").exists())
        self.net.join("Casa", "the right password")
        self.steps(4)
        self.assertEqual((self.net.mode, self.net.ssid, self.net.joining["stage"]), ("wifi", "Casa", "done"))
        self.assertNotIn("the right password", "\n".join(self.ran))

    def test_keeps_the_old_wifi_when_a_new_one_fails(self):
        self.net.join("Casa", "the right password")
        self.steps(4)
        self.net.join("Elsewhere", "whatever it is")
        self.steps(4)
        self.assertIn("couldn't find", self.net.joining["message"])
        self.assertEqual((self.net.mode, self.net.ssid), ("wifi", "Casa"))

    def test_waits_for_a_router_that_is_restarting(self):
        self.net.join("Casa", "the right password")
        self.steps(4)
        self.up, self.here = None, {}
        self.steps(160)
        self.assertEqual(self.net.mode, "offline")
        self.steps(40)
        self.assertEqual(self.net.mode, "own")
        self.here, self.visitors = {"Casa": "the right password"}, True
        self.steps(400)
        self.assertEqual(self.net.mode, "own")
        self.visitors = False
        self.steps(8)
        self.assertEqual(self.net.mode, "wifi")

    def test_a_cable_is_enough(self):
        self.cable = True
        self.steps(400)
        self.assertEqual((self.net.mode, self.up), ("cable", None))

    def test_without_a_setup_code_there_is_no_own_wifi(self):
        self.net.kit = None
        self.steps(60)
        self.assertEqual(self.up, None)

    def test_files_cant_be_bent(self):
        text = hs.wifi_file("x", "a\\b", " p\\w=;#[x] é\t").decode()
        self.assertIn("ssid=97;92;98;", text)
        self.assertIn("psk=\\sp\\\\w=;#[x] é\\t\n", text)
        self.assertNotIn("hidden", text)
        for ssid, password in [("", "12345678"), ("x\n[ipv4]", "12345678"), ("é" * 17, "12345678"), ("x", "short"), ("x", "12345678\npsk=1"), ("x", "z" * 64), (None, "12345678"), ("x", None)]:
            with self.assertRaises(hs.Problem):
                hs.check_wifi(ssid, password)
        hs.check_wifi("x", "")
        hs.check_wifi("x", "A1" * 32)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Update(Fresh):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory()
        cls.folder = pathlib.Path(cls.work.name)
        for name in ("ours", "theirs"):
            subprocess.run(["openssl", "genpkey", "-algorithm", "ed25519", "-out", cls.folder / f"{name}.pem"], check=True)
        cls.public = subprocess.run(["openssl", "pkey", "-in", cls.folder / "ours.pem", "-pubout"], check=True, capture_output=True).stdout
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=cls.work.name))
        cls.server.handle_error = lambda *args: None
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.work.cleanup()

    def setUp(self):
        super().setUp()
        self.parts = {"boot": os.urandom(3 * hs.MIB), "system": os.urandom(5 * hs.MIB + 123)}
        hs.UPDATE_KEY.write_bytes(self.public)
        hs.CARD_INFO.write_text(json.dumps({"version": "1.0.0", "updates": f"http://127.0.0.1:{self.server.server_port}/online"}))
        for slot in ("active", "other"):
            for part in self.parts:
                (hs.ROOT / "dev/disk/by-slot" / slot / part).write_bytes(b"\x11" * 8 * hs.MIB)
        hs.AUTOBOOT.write_text("old")
        self.publish()
        self.net = mock.Mock(online=True)

    def publish(self, version="1.1.0", key="ours"):
        source = self.folder / "parts"
        source.mkdir(exist_ok=True)
        for part, data in self.parts.items():
            (source / f"{part}.img").write_bytes(data)
        (source / "card.json").write_text(json.dumps({"version": version}))
        packer.pack(source, self.folder / f"{key}.pem", self.folder / "online")

    def updates(self, trial=None):
        if trial is not None:
            hs.TRYBOOT.write_bytes(b"\0\0\0\1" if trial else b"\0\0\0\0")
        return hs.Updates(self.net)

    def finish(self, updates):
        updates.start()
        for thread in threading.enumerate():
            if thread is not threading.current_thread() and thread.name.endswith("(install)"):
                thread.join(20)

    def other(self, part):
        return (hs.OTHER_SLOT / part).read_bytes()

    def test_writes_the_copy_that_is_not_running_and_tries_it(self):
        updates = self.updates()
        updates.check()
        self.assertEqual(updates.status()["available"], "1.1.0")
        self.finish(updates)
        self.assertEqual(updates.stage, "restarting")
        for part, data in self.parts.items():
            self.assertEqual(self.other(part)[:len(data)], data)
            self.assertEqual((hs.OTHER_SLOT.parent / "active" / part).read_bytes(), b"\x11" * 8 * hs.MIB)
        self.assertIn("systemctl reboot --reboot-argument=0 tryboot", self.ran)
        self.assertEqual(hs.AUTOBOOT.read_text(), "old")

    def test_refuses_what_isnt_ours_or_isnt_newer(self):
        self.publish(key="theirs")
        updates = self.updates()
        with self.assertRaisesRegex(hs.Problem, "isn't from HomeRadar"):
            updates.check()
        letter = self.folder / "online/homeradar-card.json"
        self.publish()
        letter.write_text(letter.read_text().replace("1.1.0", "9.1.0"))
        with self.assertRaisesRegex(hs.Problem, "isn't from HomeRadar"):
            updates.check()
        for version in ("1.0.0", "0.9.9"):
            self.publish(version)
            updates.check()
            self.assertIsNone(updates.status()["available"])
        with self.assertRaises(hs.Problem):
            updates.start()
        letter.write_text("{}")
        with self.assertRaisesRegex(hs.Problem, "Couldn't look"):
            updates.check()

    def test_a_damaged_download_changes_nothing(self):
        for damage in ("swap", "cut", "missing"):
            self.publish()
            updates = self.updates()
            updates.check()
            file = self.folder / "online/system-1.1.0.img.gz"
            if damage == "swap":
                file.write_bytes((self.folder / "online/boot-1.1.0.img.gz").read_bytes())
            elif damage == "cut":
                file.write_bytes(file.read_bytes()[:hs.MIB])
            else:
                file.unlink()
            self.finish(updates)
            self.assertEqual(updates.stage, "failed", damage)
            self.assertIn("HomeRadar works as before", updates.message)
            self.assertFalse(any("reboot" in line for line in self.ran))
            self.assertFalse(hs.TRIAL.exists())

    def test_too_big_for_the_card(self):
        (hs.OTHER_SLOT / "system").write_bytes(b"\x11" * hs.MIB)
        updates = self.updates()
        updates.check()
        self.finish(updates)
        self.assertIn("doesn't fit", updates.message)

    def test_cards_without_a_key_or_address_dont_look(self):
        for info in ({"version": "1.0.0"}, {"version": "1.0.0", "updates": "http://example.com/"}, {}):
            hs.CARD_INFO.write_text(json.dumps(info))
            updates = self.updates()
            self.assertFalse(updates.status()["can"])
            with self.assertRaises(hs.Problem):
                updates.check()

    def judge(self, healthy, online=True, was_online=True):
        hs.write_private(hs.TRIAL, json.dumps({"version": "1.1.0", "online": was_online}).encode())
        self.answers["rpi-slot-tryboot"] = (0, "[all]\ntryboot_a_b=1\nboot_partition=3\n[tryboot]\nboot_partition=2\n")
        self.net.online = online
        updates, now = self.updates(trial=True), [0.0]
        self.assertEqual(updates.status()["stage"], "trying")

        def wait(seconds):
            now[0] += seconds
        updates.judge(healthy=lambda: healthy(now[0]), wait=wait, clock=lambda: now[0])
        return updates

    def test_keeps_a_version_that_works(self):
        updates = self.judge(lambda now: now > 40)
        self.assertEqual(updates.stage, "idle")
        self.assertIn("boot_partition=3", hs.AUTOBOOT.read_text())
        self.assertTrue(hs.SETTLED.exists())
        self.assertNotIn("systemctl reboot", self.ran)

    def test_goes_back_from_one_that_doesnt(self):
        for healthy, online in ((lambda now: False, True), (lambda now: int(now) % 20 < 10, True), (lambda now: True, False)):
            self.ran.clear()
            self.judge(healthy, online=online)
            self.assertEqual(self.ran, ["systemctl reboot"])
            self.assertEqual(hs.AUTOBOOT.read_text(), "old")
        self.assertEqual(self.judge(lambda now: True, online=False, was_online=False).stage, "idle")

    def test_says_so_after_going_back(self):
        hs.write_private(hs.TRIAL, json.dumps({"version": "1.1.0", "online": True}).encode())
        updates = self.updates(trial=False)
        updates.judge()
        self.assertEqual(updates.stage, "failed")
        self.assertIn("went back to 1.0.0", updates.message)
        self.assertFalse(hs.TRIAL.exists())
        self.assertEqual(self.ran, [])


class Card(Fresh):
    def test_makes_a_sticker_and_a_setup_file(self):
        (hs.ROOT / "bootfs/autoboot.txt").write_text("x")
        with tempfile.TemporaryDirectory() as out:
            with mock.patch("sys.argv", ["make-card.py", str(hs.ROOT / "bootfs"), "--stickers", out]), mock.patch("builtins.print"):
                make.main()
                with self.assertRaises(SystemExit):
                    make.main()
            kit = json.loads(hs.CARD_KIT.read_text())
            self.assertTrue(hs.check_kit(kit))
            picture = pathlib.Path(out, f"{kit['name']}.svg").read_text()
            self.assertIn(kit["password"], picture)
            self.assertNotIn(kit["setup"], picture)


if __name__ == "__main__":
    unittest.main()
