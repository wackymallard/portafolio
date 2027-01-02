"""Stands in for the Pi's Bluetooth service on a private message bus, with a room box offering Improv.

Prints what it was asked, one line each. FAKE_BOX: "joins", "bad_wifi" or
"away". FAKE_ADDRESS is the box's. If FAKE_JOINED is set, that file is made
once the box has joined.
"""
import os
import sys

import dbus
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

PROPERTIES = "org.freedesktop.DBus.Properties"
OBJECTS = "org.freedesktop.DBus.ObjectManager"
HCI = "/org/bluez/hci0"
BOX = HCI + "/dev_box"
UUID = "00467768-6228-2272-4663-27747826800%d"
MODE = os.environ["FAKE_BOX"]
ADDRESS = os.environ["FAKE_ADDRESS"]


def log(*words):
    print(*words, flush=True)


dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SystemBus()
name = dbus.service.BusName("org.bluez", bus)
nodes = {}


class Node(dbus.service.Object):
    def __init__(self, path, interface, properties):
        super().__init__(bus, path)
        self.interface, self.properties = interface, properties
        nodes[path] = self

    @dbus.service.method(PROPERTIES, in_signature="ss", out_signature="v")
    def Get(self, _interface, key):
        return self.properties[key]

    @dbus.service.method(PROPERTIES, in_signature="ssv")
    def Set(self, _interface, key, value):
        log("set", key, bool(value))
        self.properties[key] = value

    @dbus.service.signal(PROPERTIES, signature="sa{sv}as")
    def PropertiesChanged(self, interface, changes, gone):
        pass


class Root(dbus.service.Object):
    @dbus.service.method(OBJECTS, out_signature="a{oa{sa{sv}}}")
    def GetManagedObjects(self):
        return {path: {node.interface: node.properties} for path, node in nodes.items()}

    @dbus.service.signal(OBJECTS, signature="oa{sa{sv}}")
    def InterfacesAdded(self, path, interfaces):
        pass


class Adapter(Node):
    @dbus.service.method("org.bluez.Adapter1", in_signature="a{sv}")
    def SetDiscoveryFilter(self, _options):
        pass

    @dbus.service.method("org.bluez.Adapter1")
    def StartDiscovery(self):
        log("looking")
        if MODE != "away":
            GLib.timeout_add(int(os.environ.get("FAKE_DELAY_MS", "50")), appear)

    @dbus.service.method("org.bluez.Adapter1")
    def StopDiscovery(self):
        log("stopped looking")

    @dbus.service.method("org.bluez.Adapter1", in_signature="o")
    def RemoveDevice(self, path):
        log("forgot", path)


class Box(Node):
    tries = 0

    @dbus.service.method("org.bluez.Device1")
    def Connect(self):
        self.tries += 1
        if self.tries == 1:
            raise dbus.DBusException("le-connection-abort-by-local", name="org.bluez.Error.Failed")
        log("connected")
        for number in range(1, 6):
            Characteristic(BOX + "/service0/char%d" % number, "org.bluez.GattCharacteristic1", {"UUID": UUID % number})
        self.properties["ServicesResolved"] = True
        GLib.idle_add(lambda: self.PropertiesChanged("org.bluez.Device1", {"ServicesResolved": True}, []))


class Characteristic(Node):
    buffer = b""

    @dbus.service.method("org.bluez.GattCharacteristic1", in_signature="a{sv}", out_signature="ay")
    def ReadValue(self, _options):
        return dbus.ByteArray(b"\x02")

    @dbus.service.method("org.bluez.GattCharacteristic1")
    def StartNotify(self):
        pass

    @dbus.service.method("org.bluez.GattCharacteristic1", in_signature="aya{sv}", byte_arrays=True)
    def WriteValue(self, value, options):
        assert len(value) <= 20 and options["type"] == "request"
        self.buffer += bytes(value)
        # As ESPHome's improv_ble puts them together.
        if len(self.buffer) >= 3 and len(self.buffer) - 3 == self.buffer[1]:
            assert sum(self.buffer[:-1]) & 0xFF == self.buffer[-1], "checksum"
            end = 3 + self.buffer[2]
            ssid, password = self.buffer[3:end], self.buffer[end + 1:end + 1 + self.buffer[end]]
            log("wifi", ssid.decode(), "password", len(password), "characters")
            tell(1, 3)
            GLib.timeout_add(int(os.environ.get("FAKE_DELAY_MS", "50")), tried)


def tell(number, value):
    nodes[BOX + "/service0/char%d" % number].PropertiesChanged(
        "org.bluez.GattCharacteristic1", {"Value": dbus.ByteArray(bytes([value]))}, []
    )


def tried():
    if MODE == "bad_wifi":
        tell(2, 3)
        tell(1, 2)
    else:
        if os.environ.get("FAKE_JOINED"):
            open(os.environ["FAKE_JOINED"], "w", encoding="utf-8").close()
        tell(1, 4)
    return False


def appear():
    # Someone else's device first: it isn't the one on the sticker.
    root.InterfacesAdded(HCI + "/dev_other", {"org.bluez.Device1": {"Address": "AA:AA:AA:AA:AA:AA"}})
    if BOX not in nodes:
        Box(BOX, "org.bluez.Device1", {"Address": ADDRESS, "ServicesResolved": False})
    root.InterfacesAdded(BOX, {"org.bluez.Device1": nodes[BOX].properties})
    return False


root = Root(bus, "/")
Adapter(HCI, "org.bluez.Adapter1", {"Address": "D8:3A:DD:00:00:01", "Powered": False})
log("up")
GLib.timeout_add_seconds(int(os.environ.get("FAKE_SECONDS", "30")), sys.exit)
GLib.MainLoop().run()
