#!/usr/bin/env python3
"""Gets a phone's Bluetooth key (IRK) by letting the phone pair with this Pi.

The bridge runs this when someone adds a phone from the app. It needs root:
the system's Bluetooth service (BlueZ) keeps the keys in files only root can
read. It uses what Raspberry Pi OS already has: BlueZ, python3-dbus and
python3-gi.

What happens:
 1. For up to 3 minutes the Pi shows up in the phone's Bluetooth settings as a
    heart rate monitor called "HomeRadar 4821" (phones list those; the number
    is new each time, because iPhones hide names they have seen before).
 2. Someone taps it and agrees to pair. The phone hands over its key.
 3. This reads the key, checks it against the address the phone was using,
    prints it, and makes the Pi forget the phone: nothing stays paired.

Only the first phone to pair is read. It prints one JSON object per line (see
apps/bridge/src/phones/capture.ts) and stops when its input closes.
"""

import configparser
import json
import os
import random
import sys

import dbus
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

BLUEZ = "org.bluez"
PROPERTIES = "org.freedesktop.DBus.Properties"
OBJECTS = "org.freedesktop.DBus.ObjectManager"
ROOT = "/app/homeradar"
HEART_RATE = "0000180d-0000-1000-8000-00805f9b34fb"
HEART_RATE_MEASUREMENT = "00002a37-0000-1000-8000-00805f9b34fb"
BODY_LOCATION = "00002a38-0000-1000-8000-00805f9b34fb"
HEART_RATE_SENSOR = 0x0340
WAIT_SECONDS = 180
STATE_DIR = os.environ.get("HOMERADAR_BLUETOOTH_DIR", "/var/lib/bluetooth")


def say(**event):
    print(json.dumps(event), flush=True)


class Problem(Exception):
    """Something to report by its code, such as "no_bluetooth"."""


# --- AES, for checking a key against an address ------------------------------
# One block at a time, a handful of times: small beats fast here, and it saves
# the Pi from needing a cryptography package.

def _times2(a):
    return ((a << 1) ^ 0x1B) & 0xFF if a & 0x80 else a << 1


def _make_sbox():
    sbox = [0] * 256
    p = q = 1
    while True:
        p = p ^ _times2(p)
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        if q & 0x80:
            q ^= 0x09
        rotated = [((q << n) | (q >> (8 - n))) & 0xFF for n in range(5)]
        sbox[p] = rotated[0] ^ rotated[1] ^ rotated[2] ^ rotated[3] ^ rotated[4] ^ 0x63
        if p == 1:
            break
    sbox[0] = 0x63
    return sbox


SBOX = _make_sbox()


def aes128(key, block):
    words = [list(key[i:i + 4]) for i in range(0, 16, 4)]
    rcon = 1
    for i in range(4, 44):
        word = list(words[i - 1])
        if i % 4 == 0:
            word = [SBOX[b] for b in word[1:] + word[:1]]
            word[0] ^= rcon
            rcon = _times2(rcon)
        words.append([a ^ b for a, b in zip(words[i - 4], word)])
    keys = [sum(words[i:i + 4], []) for i in range(0, 44, 4)]
    state = [a ^ b for a, b in zip(block, keys[0])]
    for number in range(1, 11):
        state = [SBOX[b] for b in state]
        state = [state[(i + 4 * (i % 4)) % 16] for i in range(16)]
        if number < 10:
            mixed = []
            for c in range(0, 16, 4):
                col = state[c:c + 4]
                whole = col[0] ^ col[1] ^ col[2] ^ col[3]
                mixed += [col[i] ^ whole ^ _times2(col[i] ^ col[(i + 1) % 4]) for i in range(4)]
            state = mixed
        state = [a ^ b for a, b in zip(state, keys[number])]
    return bytes(state)


def made_with(key, address):
    """Whether a phone with this key would use this address ("5A:1B:...")."""
    raw = bytes.fromhex(address.replace(":", ""))
    return raw[0] >> 6 == 1 and aes128(key, bytes(13) + raw[:3])[13:] == raw[3:]


def key_from_info(text, addresses):
    """The key in BlueZ's file about a phone, as hex the way the bridge wants it, or None.

    BlueZ writes the key back to front. The phone's own addresses settle it
    when one of them was seen; otherwise trust that.
    """
    info = configparser.ConfigParser(interpolation=None, strict=False)
    info.optionxform = str
    try:
        info.read_string(text)
        stored = bytes.fromhex(info.get("IdentityResolvingKey", "Key"))
    except (configparser.Error, ValueError):
        return None
    if len(stored) != 16 or not any(stored):
        return None
    for key in (stored[::-1], stored):
        if any(made_with(key, a) for a in addresses):
            return key.hex()
    return stored[::-1].hex()


# --- what the phone sees -----------------------------------------------------

class Thing(dbus.service.Object):
    """Something BlueZ asks about, with fixed properties."""

    def __init__(self, bus, path, interface, properties):
        super().__init__(bus, path)
        self.path = dbus.ObjectPath(path)
        self.interface = interface
        self.properties = properties

    @dbus.service.method(PROPERTIES, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return self.properties if interface == self.interface else {}

    @dbus.service.method(PROPERTIES, in_signature="ss", out_signature="v")
    def Get(self, _interface, name):
        return self.properties[name]


class Advertisement(Thing):
    @dbus.service.method("org.bluez.LEAdvertisement1")
    def Release(self):
        pass


class Characteristic(Thing):
    """Can only be read by a paired phone, so reading it makes the phone offer to pair."""

    @dbus.service.method("org.bluez.GattCharacteristic1", in_signature="a{sv}", out_signature="ay")
    def ReadValue(self, _options):
        return dbus.ByteArray(b"\x01")

    @dbus.service.method("org.bluez.GattCharacteristic1")
    def StartNotify(self):
        pass

    @dbus.service.method("org.bluez.GattCharacteristic1")
    def StopNotify(self):
        pass


class Application(dbus.service.Object):
    def __init__(self, bus, things):
        super().__init__(bus, ROOT)
        self.things = things

    @dbus.service.method(OBJECTS, out_signature="a{oa{sa{sv}}}")
    def GetManagedObjects(self):
        return {t.path: {t.interface: t.properties} for t in self.things}


class Agent(dbus.service.Object):
    """Agrees to pair: the person agrees on the phone. Refuses once one phone has."""

    def __init__(self, bus, path, capture):
        super().__init__(bus, path)
        self.capture = capture

    def _check(self, device):
        if self.capture.paired not in (None, device):
            raise dbus.DBusException("Another phone is pairing", name="org.bluez.Error.Rejected")

    @dbus.service.method("org.bluez.Agent1", in_signature="o")
    def RequestAuthorization(self, device):
        self._check(device)

    @dbus.service.method("org.bluez.Agent1", in_signature="ou")
    def RequestConfirmation(self, device, _passkey):
        self._check(device)

    @dbus.service.method("org.bluez.Agent1", in_signature="os")
    def AuthorizeService(self, device, _uuid):
        self._check(device)

    @dbus.service.method("org.bluez.Agent1")
    def Release(self):
        pass

    @dbus.service.method("org.bluez.Agent1")
    def Cancel(self):
        pass


class Capture:
    def __init__(self, bus, loop):
        self.bus = bus
        self.loop = loop
        self.paired = None
        self.addresses = {}
        self.already = set()
        self.ended = False
        self.undo = []
        self.name = "HomeRadar %04d" % random.SystemRandom().randrange(1000, 10000)

    def object(self, path, interface):
        return dbus.Interface(self.bus.get_object(BLUEZ, path), interface)

    def start(self):
        try:
            objects = self.object("/", OBJECTS).GetManagedObjects()
        except dbus.DBusException as error:
            raise Problem("no_bluetooth") from error
        needed = ("org.bluez.GattManager1", "org.bluez.LEAdvertisingManager1")
        self.adapter = next((p for p, i in objects.items() if all(n in i for n in needed)), None)
        if self.adapter is None:
            raise Problem("no_bluetooth")
        self.adapter_address = str(objects[self.adapter]["org.bluez.Adapter1"]["Address"])
        # Anything paired before this (a keyboard, say) is none of our business.
        self.already = {p for p, i in objects.items() if i.get("org.bluez.Device1", {}).get("Paired")}
        for path, interfaces in objects.items():
            self.seen(path, interfaces)

        self.bus.add_signal_receiver(self.seen, "InterfacesAdded", OBJECTS, BLUEZ)
        self.bus.add_signal_receiver(self.changed, "PropertiesChanged", PROPERTIES, BLUEZ, path_keyword="path")

        self.set_adapter("Powered", True)
        self.set_adapter("Pairable", True)

        manager = self.object("/org/bluez", "org.bluez.AgentManager1")
        self.agent = Agent(self.bus, ROOT + "/agent", self)
        manager.RegisterAgent(ROOT + "/agent", "NoInputNoOutput")
        self.undo.append(lambda: manager.UnregisterAgent(ROOT + "/agent"))
        manager.RequestDefaultAgent(ROOT + "/agent")

        service = ROOT + "/service0"
        text = lambda *items: dbus.Array(items, signature="s")
        self.things = [
            Thing(self.bus, service, "org.bluez.GattService1", {"UUID": HEART_RATE, "Primary": True}),
            Characteristic(self.bus, service + "/char0", "org.bluez.GattCharacteristic1", {
                "UUID": HEART_RATE_MEASUREMENT, "Service": dbus.ObjectPath(service),
                "Flags": text("encrypt-read", "encrypt-notify"),
            }),
            Characteristic(self.bus, service + "/char1", "org.bluez.GattCharacteristic1", {
                "UUID": BODY_LOCATION, "Service": dbus.ObjectPath(service), "Flags": text("encrypt-read"),
            }),
        ]
        self.application = Application(self.bus, self.things)
        self.advertisement = Advertisement(self.bus, ROOT + "/advertisement", "org.bluez.LEAdvertisement1", {
            "Type": "peripheral",
            "ServiceUUIDs": text(HEART_RATE),
            "LocalName": self.name,
            "Appearance": dbus.UInt16(HEART_RATE_SENSOR),
            "Discoverable": True,
        })
        # These call back into this program, so they must not block it.
        gatt = self.object(self.adapter, "org.bluez.GattManager1")
        gatt.RegisterApplication(ROOT, {}, reply_handler=self.advertise, error_handler=self.refused)
        self.undo.append(lambda: gatt.UnregisterApplication(ROOT))

    def set_adapter(self, name, value):
        properties = self.object(self.adapter, PROPERTIES)
        before = properties.Get("org.bluez.Adapter1", name)
        if bool(before) == value:
            return
        try:
            properties.Set("org.bluez.Adapter1", name, dbus.Boolean(value))
        except dbus.DBusException as error:
            raise Problem("no_bluetooth") from error
        self.undo.append(lambda: properties.Set("org.bluez.Adapter1", name, before))

    def advertise(self):
        if self.ended:
            return
        manager = self.object(self.adapter, "org.bluez.LEAdvertisingManager1")
        path = ROOT + "/advertisement"
        manager.RegisterAdvertisement(path, {}, reply_handler=lambda: say(event="ready", name=self.name), error_handler=self.refused)
        self.undo.append(lambda: manager.UnregisterAdvertisement(path))

    def refused(self, error):
        print(error, file=sys.stderr)
        self.end("failed")

    def seen(self, path, interfaces):
        device = interfaces.get("org.bluez.Device1")
        if device:
            self.note(path, device)

    def changed(self, interface, changes, _gone, path=None):
        if interface == "org.bluez.Device1":
            self.note(path, changes)

    def note(self, path, properties):
        """Keeps the addresses a phone has used, and notices when it has paired."""
        if "Address" in properties:
            self.addresses.setdefault(path, []).append(str(properties["Address"]))
        if properties.get("Paired") and path not in self.already and self.paired is None and not self.ended:
            self.paired = path
            # BlueZ says "paired" a moment before the key is in its file.
            self.tries = 0
            GLib.timeout_add(250, self.read)

    def read(self):
        if self.ended:
            return False
        self.tries += 1
        try:
            identity = str(self.object(self.paired, PROPERTIES).Get("org.bluez.Device1", "Address"))
            with open(os.path.join(STATE_DIR, self.adapter_address, identity, "info"), encoding="utf-8") as file:
                key = key_from_info(file.read(), self.addresses.get(self.paired, []))
        except (OSError, dbus.DBusException):
            key = None
        if key is None and self.tries < 20:
            return True
        if key:
            self.ended = True
            say(event="key", irk=key)
            self.loop.quit()
        else:
            self.end("no_key")
        return False

    def end(self, code):
        if not self.ended:
            self.ended = True
            say(event="error", code=code)
            self.loop.quit()

    def clean_up(self):
        if self.paired:
            self.undo.append(lambda: self.object(self.adapter, "org.bluez.Adapter1").RemoveDevice(self.paired))
        for step in reversed(self.undo):
            try:
                step()
            except dbus.DBusException as error:
                print(error, file=sys.stderr)


def main():
    dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
    loop = GLib.MainLoop()
    try:
        capture = Capture(dbus.SystemBus(), loop)
    except dbus.DBusException:
        say(event="error", code="no_bluetooth")
        return

    def input_closed(*_args):
        if os.read(0, 1024):
            return True
        capture.ended = True
        loop.quit()
        return False

    GLib.io_add_watch(0, GLib.IO_IN | GLib.IO_HUP, input_closed)
    GLib.timeout_add_seconds(WAIT_SECONDS, lambda: capture.end("timeout"))
    try:
        capture.start()
        loop.run()
    except Problem as problem:
        say(event="error", code=str(problem))
    except dbus.DBusException as error:
        print(error, file=sys.stderr)
        say(event="error", code="failed")
    finally:
        capture.clean_up()


if __name__ == "__main__":
    main()
