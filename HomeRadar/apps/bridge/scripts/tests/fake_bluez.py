"""Stands in for the Pi's Bluetooth service on a private message bus, with a phone that pairs.

Prints what it was asked, one line each. FAKE_PHONE: "pairs", "no_key" or "never".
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
MODE = os.environ["FAKE_PHONE"]
STATE = os.environ["HOMERADAR_BLUETOOTH_DIR"]
ADAPTER_ADDRESS = "D8:3A:DD:00:00:01"
# From the Bluetooth specification's sample: this key makes this address.
KEY_BACK_TO_FRONT = bytes.fromhex("ec0234a357c8ad05341010a60a397d9b")[::-1].hex().upper()
PRIVATE = "70:81:94:0D:FB:AA"
IDENTITY = "3C:22:FB:00:00:02"


def log(*words):
    print(*words, flush=True)


dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SystemBus()
name = dbus.service.BusName("org.bluez", bus)


class Node(dbus.service.Object):
    def __init__(self, path, interface, properties):
        super().__init__(bus, path)
        self.interface, self.properties = interface, properties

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
        empty = dbus.Dictionary({}, signature="sv")
        keyboard = {"org.bluez.Device1": {"Address": "AA:AA:AA:AA:AA:AA", "Paired": True}}
        return {
            HCI: {"org.bluez.Adapter1": adapter.properties, "org.bluez.GattManager1": empty, "org.bluez.LEAdvertisingManager1": empty},
            HCI + "/dev_keyboard": keyboard,
        }

    @dbus.service.signal(OBJECTS, signature="oa{sa{sv}}")
    def InterfacesAdded(self, path, interfaces):
        pass


class Manager(dbus.service.Object):
    @dbus.service.method("org.bluez.AgentManager1", in_signature="os", sender_keyword="sender")
    def RegisterAgent(self, path, capability, sender=None):
        adapter.agent = dbus.Interface(bus.get_object(sender, path), "org.bluez.Agent1")
        log("agent", capability)

    @dbus.service.method("org.bluez.AgentManager1", in_signature="o")
    def RequestDefaultAgent(self, _path):
        pass

    @dbus.service.method("org.bluez.AgentManager1", in_signature="o")
    def UnregisterAgent(self, _path):
        log("agent gone")


class Adapter(Node):
    @dbus.service.method("org.bluez.GattManager1", in_signature="oa{sv}", sender_keyword="sender", async_callbacks=("ok", "bad"))
    def RegisterApplication(self, path, _options, sender=None, ok=None, bad=None):
        def got(objects):
            flags = [str(f) for i in objects.values() for c in i.values() for f in c.get("Flags", [])]
            log("application", len(objects), "encrypted" if flags and all(f.startswith("encrypt-") for f in flags) else "OPEN")
            ok()
        dbus.Interface(bus.get_object(sender, path), OBJECTS).GetManagedObjects(reply_handler=got, error_handler=bad)

    @dbus.service.method("org.bluez.GattManager1", in_signature="o")
    def UnregisterApplication(self, _path):
        log("application gone")

    @dbus.service.method("org.bluez.LEAdvertisingManager1", in_signature="oa{sv}", sender_keyword="sender", async_callbacks=("ok", "bad"))
    def RegisterAdvertisement(self, path, _options, sender=None, ok=None, bad=None):
        def got(properties):
            log("advertising", str(properties["LocalName"]).split(" ")[0], str(properties["ServiceUUIDs"][0])[:8])
            ok()
            if MODE != "never":
                GLib.timeout_add(int(os.environ.get("FAKE_DELAY_MS", "50")), phone_pairs)
        dbus.Interface(bus.get_object(sender, path), PROPERTIES).GetAll("org.bluez.LEAdvertisement1", reply_handler=got, error_handler=bad)

    @dbus.service.method("org.bluez.LEAdvertisingManager1", in_signature="o")
    def UnregisterAdvertisement(self, _path):
        log("advertising gone")

    @dbus.service.method("org.bluez.Adapter1", in_signature="o")
    def RemoveDevice(self, path):
        log("forgot", path)


def phone_pairs():
    path = HCI + "/dev_phone"
    phone = Node(path, "org.bluez.Device1", {"Address": PRIVATE, "Paired": False})
    root.InterfacesAdded(path, {"org.bluez.Device1": phone.properties})

    def agreed():
        phone.properties.update(Address=IDENTITY, Paired=True)
        phone.PropertiesChanged("org.bluez.Device1", {"Address": IDENTITY}, [])
        phone.PropertiesChanged("org.bluez.Device1", {"Paired": True}, [])
        GLib.timeout_add(400, write_key)

    def write_key():
        folder = os.path.join(STATE, ADAPTER_ADDRESS, IDENTITY)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "info"), "w", encoding="utf-8") as file:
            file.write("[General]\nName=100% Phone\n")
            if MODE == "pairs":
                file.write("\n[IdentityResolvingKey]\nKey=%s\n" % KEY_BACK_TO_FRONT)
        return False

    adapter.agent.RequestAuthorization(path, reply_handler=agreed, error_handler=lambda e: log("refused", e))
    return False


root = Root(bus, "/")
manager = Manager(bus, "/org/bluez")
adapter = Adapter(HCI, "org.bluez.Adapter1", {"Address": ADAPTER_ADDRESS, "Powered": True, "Pairable": False})
log("up")
GLib.timeout_add_seconds(30, sys.exit)
GLib.MainLoop().run()
