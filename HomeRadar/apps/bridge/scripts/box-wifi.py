#!/usr/bin/env python3
"""Gives a kit room box its Wi-Fi over Bluetooth, from this Pi.

The bridge runs this when someone scans a box's sticker in the app. It speaks
Improv (https://www.improv-wifi.com/ble/), the open standard ESPHome devices
use for this, through what Raspberry Pi OS already has: BlueZ, python3-dbus
and python3-gi. It doesn't need root, only an account in the "bluetooth"
group.

It reads one JSON object from its input, {"address", "ssid", "password"}, and
prints one per line (see apps/bridge/src/boxes/join.ts). It stops when it's
done or its input closes.

Improv isn't encrypted: someone with a Bluetooth receiver nearby at that
moment could read the Wi-Fi password.
"""

import json
import os
import sys

import dbus
import dbus.mainloop.glib
from gi.repository import GLib

BLUEZ = "org.bluez"
PROPERTIES = "org.freedesktop.DBus.Properties"
OBJECTS = "org.freedesktop.DBus.ObjectManager"
DEVICE = "org.bluez.Device1"
CHARACTERISTIC = "org.bluez.GattCharacteristic1"
STATUS = "00467768-6228-2272-4663-277478268001"
ERROR = "00467768-6228-2272-4663-277478268002"
COMMAND = "00467768-6228-2272-4663-277478268003"
AUTHORIZED, PROVISIONING, PROVISIONED = 2, 3, 4
SEND_WIFI = 1
UNABLE_TO_CONNECT = 3
FIND_SECONDS = 45
# The box itself gives up on a Wi-Fi after 30.
JOIN_SECONDS = 45
CONNECT_TRIES = 4
# What fits in one message on any Bluetooth link; the box puts them together.
PIECE = 20


def say(**event):
    print(json.dumps(event), flush=True)


class Problem(Exception):
    """Something to report by its code, such as "no_bluetooth"."""


def wifi_command(ssid, password):
    ssid, password = ssid.encode(), password.encode()
    data = bytes([len(ssid)]) + ssid + bytes([len(password)]) + password
    message = bytes([SEND_WIFI, len(data)]) + data
    return message + bytes([sum(message) & 0xFF])


class Setup:
    def __init__(self, bus, loop):
        self.bus = bus
        self.loop = loop
        self.ended = False
        self.undo = []
        self.device = None
        self.ready = False
        self.sent = False
        self.tries = 0

    def object(self, path, interface):
        return dbus.Interface(self.bus.get_object(BLUEZ, path), interface)

    def objects(self):
        return self.object("/", OBJECTS).GetManagedObjects()

    def start(self, request):
        self.address = str(request["address"]).upper()
        self.command = wifi_command(str(request["ssid"]), str(request["password"]))
        try:
            objects = self.objects()
        except dbus.DBusException as error:
            raise Problem("no_bluetooth") from error
        self.adapter = next((p for p, i in objects.items() if "org.bluez.Adapter1" in i), None)
        if self.adapter is None:
            raise Problem("no_bluetooth")
        self.bus.add_signal_receiver(self.added, "InterfacesAdded", OBJECTS, BLUEZ)
        self.bus.add_signal_receiver(self.changed, "PropertiesChanged", PROPERTIES, BLUEZ, path_keyword="path")
        properties = self.object(self.adapter, PROPERTIES)
        if not properties.Get("org.bluez.Adapter1", "Powered"):
            try:
                properties.Set("org.bluez.Adapter1", "Powered", dbus.Boolean(True))
            except dbus.DBusException as error:
                raise Problem("no_bluetooth") from error
            self.undo.append(lambda: properties.Set("org.bluez.Adapter1", "Powered", dbus.Boolean(False)))
        adapter = self.object(self.adapter, "org.bluez.Adapter1")
        # Left over from an earlier try: BlueZ would report it without hearing it.
        for path, interfaces in objects.items():
            if str(interfaces.get(DEVICE, {}).get("Address", "")).upper() == self.address:
                adapter.RemoveDevice(path)
        adapter.SetDiscoveryFilter({"Transport": "le"})
        adapter.StartDiscovery()
        self.looking = True
        self.undo.append(self.stop_looking)
        GLib.timeout_add_seconds(FIND_SECONDS, self.give_up_looking)

    def give_up_looking(self):
        if not self.ready:
            self.end("failed" if self.device else "not_found")
        return False

    def stop_looking(self):
        if self.looking:
            self.looking = False
            self.object(self.adapter, "org.bluez.Adapter1").StopDiscovery()

    def added(self, path, interfaces):
        device = interfaces.get(DEVICE)
        if device and self.device is None and not self.ended and str(device.get("Address", "")).upper() == self.address:
            self.device = path
            self.undo.append(lambda: self.object(self.adapter, "org.bluez.Adapter1").RemoveDevice(path))
            # Connecting while looking is less reliable.
            self.stop_looking()
            self.connect()

    def connect(self):
        if self.ended:
            return False
        self.tries += 1
        self.object(self.device, DEVICE).Connect(reply_handler=self.connected, error_handler=self.not_connected, timeout=30)
        return False

    def not_connected(self, error):
        print(error, file=sys.stderr)
        # First tries often fail over Bluetooth.
        if self.tries < CONNECT_TRIES:
            GLib.timeout_add(1000, self.connect)
        else:
            self.end("failed")

    def connected(self):
        if self.object(self.device, PROPERTIES).Get(DEVICE, "ServicesResolved"):
            self.talk()

    def changed(self, interface, changes, _gone, path=None):
        if self.ended or self.device is None or not str(path).startswith(str(self.device)):
            return
        if interface == DEVICE:
            if changes.get("ServicesResolved"):
                self.talk()
            elif "Connected" in changes and not changes["Connected"] and self.ready:
                self.end("failed")
        elif interface == CHARACTERISTIC and "Value" in changes and len(changes["Value"]):
            self.heard(path, int(changes["Value"][0]))

    def talk(self):
        if self.ready or self.ended:
            return
        self.paths = {
            str(i[CHARACTERISTIC]["UUID"]).lower(): p
            for p, i in self.objects().items()
            if CHARACTERISTIC in i and str(p).startswith(str(self.device) + "/")
        }
        if not all(uuid in self.paths for uuid in (STATUS, ERROR, COMMAND)):
            self.end("failed")
            return
        self.ready = True
        say(event="found")
        GLib.timeout_add_seconds(JOIN_SECONDS, lambda: self.end("wifi"))
        for uuid in (STATUS, ERROR):
            self.object(self.paths[uuid], CHARACTERISTIC).StartNotify()
        status = self.object(self.paths[STATUS], CHARACTERISTIC).ReadValue({})
        self.heard(self.paths[STATUS], int(status[0]) if len(status) else 0)

    def heard(self, path, value):
        if path == self.paths.get(STATUS):
            if value == PROVISIONED:
                self.ended = True
                say(event="joined")
                self.loop.quit()
            elif value == AUTHORIZED and not self.sent:
                self.sent = True
                command = self.object(self.paths[COMMAND], CHARACTERISTIC)
                for start in range(0, len(self.command), PIECE):
                    command.WriteValue(dbus.ByteArray(self.command[start:start + PIECE]), {"type": "request"})
        elif path == self.paths.get(ERROR) and value and self.sent:
            self.end("wifi" if value == UNABLE_TO_CONNECT else "failed")

    def end(self, code):
        if not self.ended:
            self.ended = True
            say(event="error", code=code)
            self.loop.quit()
        return False

    def clean_up(self):
        for step in reversed(self.undo):
            try:
                step()
            except dbus.DBusException as error:
                print(error, file=sys.stderr)


def main():
    try:
        request = json.loads(sys.stdin.buffer.raw.readline())
    except ValueError:
        say(event="error", code="failed")
        return
    dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
    loop = GLib.MainLoop()
    try:
        setup = Setup(dbus.SystemBus(), loop)
    except dbus.DBusException:
        say(event="error", code="no_bluetooth")
        return

    def input_closed(*_args):
        if os.read(0, 1024):
            return True
        setup.ended = True
        loop.quit()
        return False

    GLib.io_add_watch(0, GLib.IO_IN | GLib.IO_HUP, input_closed)
    try:
        setup.start(request)
        if not setup.ended:
            loop.run()
    except Problem as problem:
        say(event="error", code=str(problem))
    except (dbus.DBusException, KeyError, TypeError) as error:
        print(error, file=sys.stderr)
        say(event="error", code="failed")
    finally:
        setup.clean_up()


if __name__ == "__main__":
    main()
