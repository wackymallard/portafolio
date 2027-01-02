#!/usr/bin/env python3
"""Makes kit room boxes: programs them, each with its own key, and makes the stickers.

Needs: pip install esptool esp-idf-nvs-partition-gen segno

  esphome compile esphome/kit/room-box.yaml
  python3 esphome/kit/make-box.py make <build>/firmware.factory.bin --stickers stickers/
  python3 esphome/kit/make-box.py pack <build>/firmware.ota.bin --version 1.1.0 --out box-program/

"make" programs the ESP32 plugged in over USB and saves its sticker as a
picture to print. It erases everything that was on the ESP32.

"pack" puts an update in the folder the bridge reads (BRIDGE_BOX_PROGRAM_DIR).

A sticker is the only copy of a box's key. Delete the pictures once they're
printed: nothing else needs them.
"""
import argparse
import base64
import contextlib
import hashlib
import io
import json
import pathlib
import re
import secrets
import struct
import sys
import tempfile

PROJECT = "homeradar.kit_box"
# Where ESPHome keeps a key it was given: a 32-byte value under this name
# (esphome/components/api/api_server.cpp, NOISE_PSK_PREF_HASH).
KEY_NAME = "88491486"
NAMESPACE = "esphome"
PARTITION_TABLE = 0x8000
ESP32_CHIP = 0


class Problem(Exception):
    pass


def check_image(image):
    """An ESP32 program, by its header."""
    if len(image) < 24 or image[0] != 0xE9:
        raise Problem("That isn't an ESP32 program.")
    if struct.unpack_from("<H", image, 12)[0] != ESP32_CHIP:
        raise Problem("That program is for another kind of ESP32.")


def find_storage(factory):
    """Where the storage ("nvs") is, from the partition table inside firmware.factory.bin: (start, size)."""
    at = PARTITION_TABLE
    while factory[at:at + 2] == b"\xaa\x50":
        kind, subtype, start, size = struct.unpack_from("<BBII", factory, at + 2)
        if (kind, subtype) == (1, 2):
            return start, size
        at += 32
    raise Problem("No storage found in that file. Use firmware.factory.bin, not firmware.ota.bin.")


def storage_with_key(key, size):
    """The storage's contents, holding only the key."""
    from esp_idf_nvs_partition_gen import nvs_partition_gen

    with tempfile.TemporaryDirectory() as folder:
        source, output = pathlib.Path(folder, "in.csv"), pathlib.Path(folder, "out.bin")
        value = base64.b64encode(key).decode()
        source.write_text(f"key,type,encoding,value\n{NAMESPACE},namespace,,\n{KEY_NAME},data,base64,{value}\n", encoding="utf-8")
        with contextlib.redirect_stdout(io.StringIO()):
            nvs_partition_gen.generate(argparse.Namespace(input=str(source), output=str(output), size=hex(size), version=2, outdir=folder))
        return output.read_bytes()


def with_key(factory, key):
    """The whole flash for one box: the program, with the box's key in its storage."""
    if len(factory) <= 0x1000 or factory[0x1000] != 0xE9:
        raise Problem("Use firmware.factory.bin: it has everything a new box needs.")
    check_image(factory[0x1000:])
    start, size = find_storage(factory)
    image = bytearray(factory)
    if len(image) < start + size:
        raise Problem("That file is cut short.")
    image[start:start + size] = storage_with_key(key, size)
    return bytes(image)


def sticker_link(mac, key):
    return f"homeradar://box?v=1&m={mac}&k={base64.urlsafe_b64encode(key).decode().rstrip('=')}"


def sticker_name(mac):
    return f"Room Box {mac[-6:].lower()}"


def save_sticker(mac, key, folder):
    import segno

    code = segno.make(sticker_link(mac, key), error="m", micro=False)
    across = code.symbol_size(border=4)[0]
    svg = code.svg_inline(border=4, omitsize=True)
    inner = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S).group(1)
    text = '<text x="{}" y="{}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="{}">{}</text>'
    middle = across / 2
    sticker = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {across} {across + 9}" width="30mm">'
        f'<rect width="100%" height="100%" fill="#fff"/>{inner}'
        f"{text.format(middle, across + 1.5, 3.6, 'HomeRadar')}{text.format(middle, across + 6, 3.6, sticker_name(mac))}</svg>"
    )
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{mac}.svg"
    path.touch(mode=0o600)
    path.write_text(sticker, encoding="utf-8")
    return path


def make(args):
    import esptool

    factory = args.program.read_bytes()
    key = secrets.token_bytes(32)
    image = with_key(factory, key)  # before touching the box
    ports = [args.port] if args.port else esptool.get_port_list()
    if len(ports) != 1:
        raise Problem(f"Found {len(ports)} USB ports. Say which with --port. {' '.join(ports)}".rstrip())
    try:
        esp = esptool.detect_chip(ports[0])
    except esptool.FatalError as error:
        raise Problem(f"No ESP32 answered on {ports[0]}: {error}") from error
    try:
        if esp.CHIP_NAME != "ESP32":
            raise Problem(f"That's an {esp.CHIP_NAME}. Kit boxes use a plain ESP32.")
        mac = "".join(f"{b:02X}" for b in esp.read_mac())
        path = save_sticker(mac, key, args.stickers)
        esp = esptool.run_stub(esp)
        esptool.attach_flash(esp)
        esptool.erase_flash(esp)
        esptool.write_flash(esp, [(0, image)])
        esptool.verify_flash(esp, [(0, image)])
        esptool.reset_chip(esp, "hard-reset")
    except esptool.FatalError as error:
        raise Problem(f"Programming stopped: {error}. Throw this box's sticker away and run this again.") from error
    finally:
        esp._port.close()
    print(f"\nMade {sticker_name(mac)}. Print its sticker and put it on this box: {path}")


def pack(args):
    image = args.program.read_bytes()
    check_image(image)
    if not re.fullmatch(r"\d{1,5}\.\d{1,5}\.\d{1,5}", args.version):
        raise Problem("The version looks like 1.1.0.")
    # It's what the box will say it runs: a mismatch would offer the update again for ever.
    for text in (PROJECT, args.version):
        if text.encode() + b"\0" not in image:
            raise Problem(f'That program doesn\'t say "{text}" inside. Check the project lines in room-box.yaml, then build it again.')
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "room-box.bin").write_bytes(image)
    about = {"project": PROJECT, "version": args.version, "file": "room-box.bin", "sha256": hashlib.sha256(image).hexdigest()}
    (args.out / "room-box.json").write_text(json.dumps(about, indent=2) + "\n", encoding="utf-8")
    print(f"Packed {args.version} in {args.out}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    one = commands.add_parser("make", help="program the box plugged in over USB and make its sticker")
    one.add_argument("program", type=pathlib.Path, help="firmware.factory.bin")
    one.add_argument("--port", help="the USB port, if it isn't found by itself")
    one.add_argument("--stickers", type=pathlib.Path, default=pathlib.Path("stickers"))
    one.set_defaults(run=make)
    two = commands.add_parser("pack", help="put an update where the bridge reads it")
    two.add_argument("program", type=pathlib.Path, help="firmware.ota.bin")
    two.add_argument("--version", required=True)
    two.add_argument("--out", type=pathlib.Path, required=True)
    two.set_defaults(run=pack)
    args = parser.parse_args()
    try:
        args.run(args)
    except (Problem, OSError) as problem:
        sys.exit(str(problem))


if __name__ == "__main__":
    main()
