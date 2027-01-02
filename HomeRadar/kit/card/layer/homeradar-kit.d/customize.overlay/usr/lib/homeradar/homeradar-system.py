#!/usr/bin/env python3
"""The part of a HomeRadar kit that looks after the Raspberry Pi itself.

The bridge has no special rights. This program has them, and does only these:

  prepare  at each start, before the bridge: takes in what make-card.py put on
           the card (this kit's name, setup code and Wi-Fi password)
  serve    keeps the Pi reachable (your Wi-Fi, a cable, or its own "HomeRadar"
           Wi-Fi when it has neither), installs updates, and watches the
           power button

The bridge talks to it over a socket, one JSON object per line. Requests:
  {"id":1,"do":"wifi_join","ssid":"...","password":"..."}   {"id":2,"do":"wifi_clear"}
  {"id":3,"do":"update_check"}                              {"id":4,"do":"update"}
Answers: {"id":1,"ok":true,"message":""}. Whenever something changes it sends
{"status":{...}} (see Status in apps/bridge/src/system.ts).

Updates. The card holds the system twice. An update is written over the copy
that isn't running, checked, and started once as a trial ("tryboot"). Only when
HomeRadar has worked for a while does the Pi switch to it for good. Anything
else, even pulling the plug, goes back to the copy that worked.
"""
import base64
import grp
import gzip
import hashlib
import json
import os
import pathlib
import pwd
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(os.environ.get("HOMERADAR_ROOT", "/"))  # Changed by tests only.
CARD_KIT = ROOT / "bootfs/homeradar-kit.json"
AUTOBOOT = ROOT / "bootfs/autoboot.txt"
PRIVATE = ROOT / "var/lib/homeradar-system"
KIT = PRIVATE / "kit.json"
TRIAL = PRIVATE / "trial.json"
BRIDGE_DATA = ROOT / "var/lib/homeradar"
BRIDGE_STORE = BRIDGE_DATA / "bridge.json"
CARD_INFO = ROOT / "etc/homeradar/card.json"
UPDATE_KEY = ROOT / "etc/homeradar/update-key.pem"
CONNECTIONS = ROOT / "etc/NetworkManager/system-connections"
OTHER_SLOT = ROOT / "dev/disk/by-slot/other"
TRYBOOT = ROOT / "proc/device-tree/chosen/bootloader/tryboot"
RUN = ROOT / "run/homeradar"
SOCKET = RUN / "system.sock"
SETTLED = RUN / "settled"
BRIDGE_USER = "homeradar"
BRIDGE_UNIT = "homeradar-bridge.service"
HEALTH = os.environ.get("HOMERADAR_HEALTH", "http://127.0.0.1:8099/health")

OWN_WIFI = "homeradar-setup"
HOME_WIFI = "homeradar-home"
OWN_ADDRESS = "10.42.0.1"
MIB = 1 << 20


class Problem(Exception):
    """Something to tell the person, in words."""


def log(text):
    print(text, flush=True)


def run(*command, timeout=60):
    """A program's (exit code, output). Never raises for a failure of the program."""
    try:
        done = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout, text=True, errors="replace")
        return done.returncode, done.stdout
    except (OSError, subprocess.TimeoutExpired) as error:
        return 255, str(error)


def write_private(path, data, mode=0o600, owner=None):
    """Writes a whole file or nothing: a power cut can't leave half of one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".new")
    with open(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode), "wb") as out:
        if owner:
            os.fchown(out.fileno(), *owner)
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    os.replace(temporary, path)
    folder = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(folder)
    finally:
        os.close(folder)


def read_json(path):
    try:
        value = json.loads(path.read_text("utf-8"))
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


# --- This kit: its name, setup code and Wi-Fi password -----------------------

def check_kit(kit):
    shapes = {"id": r"[A-Za-z0-9_-]{8,64}", "setup": r"[A-Za-z0-9_-]{22}", "name": r"homeradar-[a-z0-9]{4,12}", "password": r"[A-Za-z0-9-]{10,63}"}
    return isinstance(kit, dict) and all(isinstance(kit.get(k), str) and re.fullmatch(shape, kit[k]) for k, shape in shapes.items())


def read_kit():
    kit = read_json(KIT)
    return kit if check_kit(kit) else None


def own_wifi_name(kit):
    return "HomeRadar " + kit["name"].removeprefix("homeradar-")


def bridge_owner():
    try:
        user = pwd.getpwnam(BRIDGE_USER)
        return user.pw_uid, user.pw_gid
    except KeyError:
        return None


def save_store(store):
    write_private(BRIDGE_STORE, json.dumps(store, indent=2).encode(), owner=bridge_owner())


def has_owner(store):
    return any(isinstance(d, dict) and d.get("owner") and d.get("pairedAt") is not None for d in store["devices"])


def arm_setup(kit):
    """Makes the sticker's setup code work whenever nobody can change this kit's settings."""
    store = read_json(BRIDGE_STORE)
    if store is None or not isinstance(store.get("devices"), list) or not isinstance(store.get("people"), list):
        if BRIDGE_STORE.exists():
            log("The bridge's data couldn't be read: starting over, and keeping the old file beside it")
            os.replace(BRIDGE_STORE, BRIDGE_STORE.with_name("bridge.json.damaged"))
        store = {"version": 1, "bridgeId": kit["id"], "people": [], "devices": []}
    elif has_owner(store) or store.get("setupSecret") == kit["setup"]:
        return
    save_store({**store, "setupSecret": kit["setup"]})


def prepare():
    if CARD_KIT.exists():
        given = read_json(CARD_KIT)
        if read_kit():
            log("This kit has its setup code already: ignoring the one on the card")
        elif check_kit(given):
            write_private(KIT, json.dumps(given).encode())
            log("Took in this kit's setup code")
        else:
            log("The setup file on the card is damaged. Make it again with make-card.py")
            return
        CARD_KIT.unlink()
    kit = read_kit()
    if not kit:
        log("This card has no setup code. Put it in a computer and run make-card.py")
        return
    arm_setup(kit)
    set_name(kit["name"])


def set_name(name):
    """The Pi's network name, <name>.local. /etc is fresh from the card at each start."""
    (ROOT / "etc/hostname").write_text(name + "\n")
    hosts = ROOT / "etc/hosts"
    lines = [line for line in (hosts.read_text() if hosts.exists() else "").splitlines() if not line.startswith("127.0.1.1")]
    hosts.write_text("\n".join([*lines, f"127.0.1.1 {name}"]) + "\n")
    if ROOT == pathlib.Path("/"):
        socket.sethostname(name)


def reset(everything):
    """Five presses: forgets the phones and the activity history. Ten: everything."""
    kit = read_kit()
    if not kit:
        return
    run("systemctl", "stop", BRIDGE_UNIT)
    try:
        if everything:
            for item in BRIDGE_DATA.iterdir() if BRIDGE_DATA.exists() else []:
                shutil.rmtree(item) if item.is_dir() and not item.is_symlink() else item.unlink()
        else:
            store = read_json(BRIDGE_STORE)
            if store and isinstance(store.get("devices"), list):
                save_store({**store, "devices": []})
            for item in BRIDGE_DATA.glob("history*"):
                shutil.rmtree(item) if item.is_dir() and not item.is_symlink() else item.unlink()
        arm_setup(kit)
    finally:
        run("systemctl", "start", BRIDGE_UNIT)
    log("Reset: erased everything" if everything else "Reset: forgot the phones and the activity history")


# --- Network ------------------------------------------------------------------

def split_fields(line):
    """One line of nmcli -t: fields between colons, with \\: and \\\\ inside them."""
    return [re.sub(r"\\(.)", r"\1", f) for f in re.findall(r"(?:^|:)((?:\\.|[^:\\])*)", line)]


def key_text(value):
    """A value in a NetworkManager file."""
    value = value.replace("\\", "\\\\").replace("\t", "\\t")
    spaces = len(value) - len(value.lstrip(" "))
    return "\\s" * spaces + value[spaces:]


def wifi_file(name, ssid, password, own=False, hidden=False):
    lines = ["[connection]", f"id={name}", "type=wifi", f"autoconnect={'false' if own else 'true'}"]
    if not own:
        lines.append("autoconnect-retries=0")
    lines += ["", "[wifi]", "ssid=" + "".join(f"{b};" for b in ssid.encode()), f"mode={'ap' if own else 'infrastructure'}"]
    if own:
        lines += ["band=bg", "channel=6"]
    else:
        # Saving power makes the Pi slow to answer the room boxes and phones.
        lines.append("powersave=2")
        if hidden:
            lines.append("hidden=true")
    if password:
        lines += ["", "[wifi-security]", "key-mgmt=wpa-psk", f"psk={key_text(password)}"]
        if own:
            lines += ["proto=rsn;", "pairwise=ccmp;"]
    if own:
        lines += ["", "[ipv4]", "method=shared", f"address1={OWN_ADDRESS}/24", "", "[ipv6]", "method=disabled"]
    return ("\n".join(lines) + "\n").encode()


def check_wifi(ssid, password):
    if not isinstance(ssid, str) or not isinstance(password, str) or not ssid.strip() or re.search(r"[\x00-\x1f\x7f]", ssid):
        raise Problem("Type the name of your Wi-Fi.")
    if len(ssid.encode()) > 32:
        raise Problem("That Wi-Fi name is too long.")
    if password and not (8 <= len(password.encode()) <= 63 or re.fullmatch(r"[0-9A-Fa-f]{64}", password)) or re.search(r"[\x00-\x1f\x7f]", password):
        raise Problem("A Wi-Fi password has 8 to 63 characters.")


class Network:
    """Keeps the Pi reachable. Everything here runs in one thread, except join() and status()."""

    def __init__(self, kit, clock=time.monotonic):
        self.kit, self.clock = kit, clock
        self.mode, self.ssid, self.nearby = "offline", None, []
        self.joining = None  # {"stage": "joining" | "done" | "failed", "ssid", "message"}
        self.asked = None
        self.offline_since = clock()
        self.tried_at = 0.0

    def status(self):
        return {"mode": self.mode, "ssid": self.ssid, "networks": self.nearby, "join": self.joining}

    @property
    def online(self):
        return self.mode in ("cable", "wifi")

    def look(self):
        code, out = run("nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device")
        mode, ssid = "offline", None
        for line in out.splitlines() if code == 0 else []:
            _, kind, state, connection = (split_fields(line) + [""] * 4)[:4]
            if not state.startswith("connected"):
                continue
            if kind == "ethernet":
                mode = "cable"
            elif kind == "wifi" and connection == OWN_WIFI and mode == "offline":
                mode = "own"
            elif kind == "wifi" and connection and connection != OWN_WIFI:
                mode = mode if mode == "cable" else "wifi"
                ssid = self.saved_name()
        self.mode, self.ssid = mode, ssid

    def saved_name(self):
        try:
            found = re.search(r"^ssid=([\d;]+)$", (CONNECTIONS / f"{HOME_WIFI}.nmconnection").read_text(), re.M)
            return bytes(int(b) for b in found[1].split(";") if b).decode(errors="replace") if found else None
        except (OSError, ValueError):
            return None

    def scan(self):
        """The Wi-Fi networks around. Not while the Pi's own Wi-Fi is on: its radio can't do both."""
        code, out = run("nmcli", "-t", "-f", "SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "yes")
        if code != 0:
            return
        best = {}
        for line in out.splitlines():
            ssid, signal, security = (split_fields(line) + ["", "", ""])[:3]
            # 802.1X is a company's Wi-Fi, with a user name.
            if ssid and len(ssid) <= 32 and signal.isdigit() and "802.1X" not in security and not ssid.startswith("HomeRadar "):
                best[ssid] = max(best.get(ssid, (0, False)), (int(signal), security not in ("", "--")))
        self.nearby = [{"ssid": s, "signal": v[0], "secure": v[1]} for s, v in sorted(best.items(), key=lambda x: -x[1][0])[:20]]

    def save(self, name, data):
        path = CONNECTIONS / f"{name}.nmconnection"
        write_private(path, data)
        run("nmcli", "connection", "load", str(path))

    def start_own(self):
        if not self.kit:
            return
        self.save(OWN_WIFI, wifi_file(OWN_WIFI, own_wifi_name(self.kit), self.kit["password"], own=True))
        code, out = run("nmcli", "--wait", "20", "connection", "up", OWN_WIFI)
        log("The HomeRadar Wi-Fi is on" if code == 0 else f"The HomeRadar Wi-Fi didn't start: {out.strip()[:200]}")
        self.look()

    def stop_own(self):
        run("nmcli", "connection", "down", OWN_WIFI)
        self.look()

    def join(self, ssid, password):
        check_wifi(ssid, password)
        if self.asked or (self.joining and self.joining["stage"] == "joining"):
            raise Problem("It's joining a Wi-Fi already.")
        self.joining = {"stage": "joining", "ssid": ssid, "message": None}
        # A moment for the answer to reach the phone: the Wi-Fi it came through may be about to go.
        self.asked = (self.clock() + 2, ssid, password)

    def clear(self):
        if self.joining and self.joining["stage"] != "joining":
            self.joining = None

    def do_join(self, ssid, password):
        before = self.mode
        path = CONNECTIONS / f"{HOME_WIFI}.nmconnection"
        old = path.read_bytes() if path.exists() else None
        if before == "own":
            self.stop_own()
            # The radio has to listen again before it can see the network.
            run("nmcli", "device", "wifi", "rescan", "ssid", ssid)
            time.sleep(3 if ROOT == pathlib.Path("/") else 0)
        # A network that doesn't say its name has to be called by it, out loud: only for those.
        hidden = all(n["ssid"] != ssid for n in self.nearby)
        self.save(HOME_WIFI, wifi_file(HOME_WIFI, ssid, password, hidden=hidden))
        code, out = run("nmcli", "--wait", "45", "connection", "up", HOME_WIFI, timeout=60)
        if code == 0:
            self.joining = {"stage": "done", "ssid": ssid, "message": None}
            log("Joined a Wi-Fi")
            self.look()
            return
        # nmcli's own words, which don't hold the password.
        log(f"Couldn't join a Wi-Fi: {out.strip()[:200]}")
        if old is None:
            run("nmcli", "connection", "delete", HOME_WIFI)
            path.unlink(missing_ok=True)
        else:
            self.save(HOME_WIFI, old)
            if before == "wifi":
                run("nmcli", "--wait", "45", "connection", "up", HOME_WIFI)
        wrong = "ecrets were required" in out or "802-1X supplicant" in out
        gone = "could not be found" in out or "No suitable device" in out
        self.joining = {
            "stage": "failed",
            "ssid": ssid,
            "message": "It couldn't join: the password looks wrong."
            if wrong
            else "It couldn't find that Wi-Fi. Check the name, and move it closer to your router."
            if gone
            else "It couldn't join that Wi-Fi. Check the name and password, and move it closer to your router.",
        }
        self.look()
        if before == "own" and not self.online:
            self.start_own()

    def own_wifi_used(self):
        code, out = run("iw", "dev", "wlan0", "station", "dump")
        return code == 0 and "Station" in out

    def forget_home(self):
        run("nmcli", "connection", "delete", HOME_WIFI)
        (CONNECTIONS / f"{HOME_WIFI}.nmconnection").unlink(missing_ok=True)

    def step(self):
        """Called every few seconds."""
        if self.asked:
            at, ssid, password = self.asked
            if self.clock() < at:
                return
            self.do_join(ssid, password)
            self.asked = None
            self.tried_at = self.clock()
        self.look()
        now = self.clock()
        saved = (CONNECTIONS / f"{HOME_WIFI}.nmconnection").exists()
        if self.online:
            self.offline_since = None
            if not self.nearby:
                self.scan()
            return
        if self.mode == "own":
            # Your Wi-Fi may be back (a router restarting). Don't throw anyone off to look.
            if saved and now - self.tried_at > 300 and not self.own_wifi_used():
                self.tried_at = now
                self.stop_own()
                if run("nmcli", "--wait", "45", "connection", "up", HOME_WIFI)[0] != 0:
                    self.start_own()
                self.look()
            return
        if self.offline_since is None:
            self.offline_since = now
        if now - self.offline_since > (180 if saved else 20):
            self.scan()
            self.tried_at = now
            self.start_own()


# --- Updates --------------------------------------------------------------------

def version_key(text):
    return tuple(int(p) for p in text.split(".")) if isinstance(text, str) and re.fullmatch(r"\d{1,5}(\.\d{1,5}){2}", text) else None


def is_trial():
    try:
        return struct.unpack(">I", TRYBOOT.read_bytes()[:4])[0] == 1
    except (OSError, struct.error):
        return False


def signed_by_us(data, signature):
    with tempfile.TemporaryDirectory() as folder:
        text, proof = pathlib.Path(folder, "text"), pathlib.Path(folder, "proof")
        text.write_bytes(data)
        proof.write_bytes(signature)
        return run("openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(UPDATE_KEY), "-rawin", "-in", str(text), "-sigfile", str(proof))[0] == 0


class Updates:
    PARTS = ("boot", "system")

    def __init__(self, network):
        info = read_json(CARD_INFO) or {}
        self.version = info.get("version") if version_key(info.get("version")) else None
        address = info.get("updates") or ""
        local = ROOT != pathlib.Path("/") and address.startswith("http://127.0.0.1")
        self.address = address.rstrip("/") + "/" if (address.startswith("https://") or local) and UPDATE_KEY.exists() and self.version else None
        self.network = network
        self.found = None
        self.stage, self.percent, self.message = "idle", 0, None
        self.checked_at = None
        self.trial = is_trial()

    def status(self):
        return {
            "version": self.version,
            "can": self.address is not None,
            "available": self.found["version"] if self.found else None,
            "stage": "trying" if self.trial else self.stage,
            "percent": self.percent,
            "message": self.message,
        }

    def fetch(self, name, limit):
        request = urllib.request.Request(urllib.parse.urljoin(self.address, name), headers={"User-Agent": "HomeRadar"})
        answer = urllib.request.urlopen(request, timeout=30)
        # A web address that sends us somewhere unencrypted isn't followed.
        if self.address.startswith("https://") and not answer.geturl().startswith("https://"):
            raise Problem("The update's address isn't secure.")
        return answer if limit is None else answer.read(limit)

    def check(self):
        """Asks whether there's a newer version. Nothing about this home is sent."""
        if not self.address:
            raise Problem("This card doesn't get updates.")
        if self.stage in ("downloading", "restarting") or self.trial:
            return
        try:
            letter = json.loads(self.fetch("homeradar-card.json", MIB))
            text, signature = letter["signed"].encode(), base64.b64decode(letter["signature"], validate=True)
            if not signed_by_us(text, signature):
                raise Problem("That update isn't from HomeRadar, so it was left alone.")
            about = json.loads(text)
            self.found = about if self.acceptable(about) else None
            self.checked_at = time.monotonic()
            if self.stage == "failed":
                self.stage, self.message = "idle", None
        except Problem:
            self.found = None
            raise
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            log(f"Couldn't look for updates: {error}")
            raise Problem("Couldn't look for updates. Check that your internet works.") from None

    def acceptable(self, about):
        if about.get("product") != "homeradar-card" or about.get("board") != "pi5" or not version_key(about.get("version")):
            return False
        for part in self.PARTS:
            file = about["files"][part]
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", file["name"]) or not re.fullmatch(r"[0-9a-f]{64}", file["sha256"]):
                return False
            if not isinstance(file["size"], int) or not 0 < file["size"] <= 8192 * MIB:
                return False
        return version_key(about["version"]) > version_key(self.version)

    def start(self):
        if not self.found:
            raise Problem("There's no update to install.")
        if self.stage in ("downloading", "restarting") or self.trial:
            raise Problem("It's updating already.")
        self.stage, self.percent, self.message = "downloading", 0, None
        threading.Thread(target=self.install, args=(self.found,), daemon=True).start()

    def install(self, about):
        try:
            total = sum(about["files"][p]["size"] for p in self.PARTS)
            done = 0
            for part in self.PARTS:
                self.write(about["files"][part], OTHER_SLOT / part, done, total)
                done += about["files"][part]["size"]
            write_private(TRIAL, json.dumps({"version": about["version"], "from": self.version, "online": self.network.online}).encode())
            self.stage = "restarting"
            log(f"Update {about['version']} is written: trying it")
            time.sleep(3 if ROOT == pathlib.Path("/") else 0)
            code, out = run("systemctl", "reboot", "--reboot-argument=0 tryboot")
            if code != 0:
                TRIAL.unlink(missing_ok=True)
                raise Problem("The Pi couldn't restart.")
        except Problem as problem:
            self.stage, self.message = "failed", str(problem)
        except (OSError, EOFError, ValueError) as error:
            log(f"The update stopped: {error}")
            self.stage, self.message = "failed", "The update didn't download properly. HomeRadar works as before. Try again."

    def write(self, file, device, before, total):
        """Downloads one part onto the copy that isn't running, then reads it back."""
        device = pathlib.Path(os.path.realpath(device))
        if os.path.realpath(ROOT / "dev/disk/by-slot/active" / device.name) == str(device):
            raise Problem("The card's layout isn't what the update expects.")
        with self.fetch(file["name"], None) as answer, gzip.GzipFile(fileobj=answer) as data, open(device, "r+b", buffering=0) as out:
            room = out.seek(0, os.SEEK_END)
            out.seek(0)
            if file["size"] > room:
                raise Problem("This update doesn't fit on this card.")
            written = 0
            while block := data.read(min(MIB, file["size"] - written + 1)):
                if written + len(block) > file["size"]:
                    raise Problem("The update is damaged. HomeRadar works as before.")
                view = memoryview(block)
                while view:
                    view = view[out.write(view):]
                written += len(block)
                self.percent = min(99, (before + written) * 100 // total)
            os.fsync(out.fileno())
            # Read what's really on the card, not what's still in memory.
            os.posix_fadvise(out.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
            out.seek(0)
            digest, left = hashlib.sha256(), file["size"]
            while left and (block := out.read(min(MIB, left))):
                digest.update(block)
                left -= len(block)
        if written != file["size"] or digest.hexdigest() != file["sha256"]:
            raise Problem("The update is damaged. HomeRadar works as before.")

    # After the restart

    def judge(self, healthy=None, wait=None, clock=time.monotonic, limit=300, steady=30):
        """On a trial start: keeps the new version once it works, or goes back."""
        about = read_json(TRIAL)
        if not self.trial:
            if about:
                TRIAL.unlink(missing_ok=True)
                self.stage, self.message = "failed", f"Update {about.get('version')} didn't start properly, so HomeRadar went back to {self.version}."
                log(self.message)
            return
        healthy, wait = healthy or self.bridge_works, wait or time.sleep
        needs_network = bool(about and about.get("online"))
        began, good_since = clock(), None
        while clock() - began < limit:
            good = healthy() and (self.network.online or not needs_network)
            good_since = (good_since if good_since is not None else clock()) if good else None
            if good_since is not None and clock() - good_since >= steady:
                self.keep()
                return
            wait(2)
        log("The new version didn't work: going back")
        run("systemctl", "reboot")

    def keep(self):
        code, out = run("rpi-slot-tryboot")
        if code != 0 or "boot_partition=" not in out:
            log("Couldn't work out which copy is running: going back")
            run("systemctl", "reboot")
            return
        write_private(AUTOBOOT, out.encode(), mode=0o644)
        TRIAL.unlink(missing_ok=True)
        RUN.mkdir(parents=True, exist_ok=True)
        SETTLED.touch()
        self.trial, self.stage, self.found, self.message = False, "idle", None, None
        log(f"Version {self.version} works: keeping it")

    @staticmethod
    def bridge_works():
        try:
            with urllib.request.urlopen(HEALTH, timeout=3) as answer:
                return json.load(answer).get("ok") is True
        except (OSError, ValueError, AttributeError):
            return False


# --- The power button ------------------------------------------------------------

class Presses:
    """Counts presses that follow each other within 1.5 seconds."""
    GAP = 1.5

    def __init__(self):
        self.count, self.last = 0, 0.0

    def press(self, now):
        self.count, self.last = self.count + 1, now

    def settled(self, now):
        """What the presses meant, once they've stopped: "off", "phones", "everything" or None."""
        if not self.count or now - self.last < self.GAP:
            return None
        count, self.count = self.count, 0
        return "everything" if count >= 10 else "phones" if 5 <= count <= 7 else "off" if count == 1 else None


def find_button():
    for name in sorted(pathlib.Path("/sys/class/input").glob("event*/device/name")):
        if name.read_text().strip() == "pwr_button":
            return pathlib.Path("/dev/input") / name.parts[-3]
    return None


def blink(times):
    """Shows that the presses were understood."""
    led = pathlib.Path("/sys/class/leds/ACT")
    try:
        before = re.search(r"\[(\S+)\]", (led / "trigger").read_text())
        (led / "trigger").write_text("none")
        for _ in range(times):
            for level in "10":
                (led / "brightness").write_text(level)
                time.sleep(0.15)
        if before:
            (led / "trigger").write_text(before[1])
    except OSError:
        pass


def watch_button(act):
    path = find_button()
    if not path:
        log("No power button on this Pi")
        return
    event, presses = struct.Struct("llHHi"), Presses()
    with open(path, "rb", buffering=0) as button:
        while True:
            if select.select([button], [], [], 0.25)[0]:
                _, _, kind, code, value = event.unpack(button.read(event.size))
                if (kind, code, value) == (1, 116, 1):
                    presses.press(time.monotonic())
            meaning = presses.settled(time.monotonic())
            if meaning:
                act(meaning)


# --- Talking to the bridge --------------------------------------------------------

class System:
    def __init__(self):
        self.network = Network(read_kit())
        self.updates = Updates(self.network)

    def status(self):
        return {"wifi": self.network.status(), "update": self.updates.status()}

    def do(self, request):
        what = request.get("do")
        if what == "wifi_join":
            self.network.join(request.get("ssid"), request.get("password"))
        elif what == "wifi_clear":
            self.network.clear()
        elif what == "update_check":
            self.updates.check()
        elif what == "update":
            self.updates.start()
        else:
            raise Problem("Unknown request.")

    def button(self, meaning):
        if meaning == "off":
            log("Power button: shutting down")
            run("systemctl", "poweroff")
            return
        blink(5 if meaning == "phones" else 20)
        reset(meaning == "everything")
        if meaning == "everything":
            self.network.forget_home()

    def talk(self, connection):
        send_lock = threading.Lock()
        gone = threading.Event()

        def send(value):
            with send_lock:
                connection.sendall(json.dumps(value).encode() + b"\n")

        def tell():
            last = None
            try:
                while not gone.is_set():
                    now = self.status()
                    if now != last:
                        send({"status": now})
                        last = json.loads(json.dumps(now))
                    gone.wait(0.3)
            except OSError:
                pass

        threading.Thread(target=tell, daemon=True).start()
        try:
            with connection, connection.makefile("rb") as lines:
                while line := lines.readline(65536):
                    request = json.loads(line)
                    try:
                        self.do(request)
                        answer = {"ok": True, "message": ""}
                    except Problem as problem:
                        answer = {"ok": False, "message": str(problem)}
                    send({"id": request.get("id"), **answer})
        except (OSError, ValueError, AttributeError):
            pass
        finally:
            gone.set()

    def listen(self):
        RUN.mkdir(parents=True, exist_ok=True)
        SOCKET.unlink(missing_ok=True)
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(str(SOCKET))
        os.chmod(SOCKET, 0o660)
        try:
            os.chown(SOCKET, 0, grp.getgrnam(BRIDGE_USER).gr_gid)
        except (KeyError, PermissionError):
            pass
        server.listen(4)
        while True:
            connection, _ = server.accept()
            threading.Thread(target=self.talk, args=(connection,), daemon=True).start()

    def serve(self):
        run("nmcli", "radio", "wifi", "on")
        for job in (self.listen, self.updates.judge, lambda: watch_button(self.button)):
            threading.Thread(target=job, daemon=True).start()
        while True:
            try:
                self.network.step()
            except OSError as error:
                log(f"Network: {error}")
            time.sleep(float(os.environ.get("HOMERADAR_STEP", "4")))


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) == 2 else ""
    if command == "prepare":
        prepare()
    elif command == "serve":
        System().serve()
    else:
        sys.exit("Use: homeradar-system.py prepare | serve")
