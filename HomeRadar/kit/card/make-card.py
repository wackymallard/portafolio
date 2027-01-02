#!/usr/bin/env python3
"""Gives a freshly written HomeRadar card its own setup code, and makes the kit's sticker.

  pip install segno
  python3 kit/card/make-card.py /Volumes/BOOTCONFIG --stickers stickers/

Write homeradar-card.img.xz to a memory card with Raspberry Pi Imager ("Use
custom"), take the card out and put it back in, then run this with the small
BOOTCONFIG drive that shows up (on Windows, a letter such as E:\\).

Every card starts out the same. This is what makes one yours: a name, a setup
code, and a password for the Wi-Fi the Pi puts up until it knows yours. The
sticker has all three, and is the only copy outside the card. Stick it on that
kit's Pi, and delete the picture.
"""
import argparse
import base64
import json
import os
import pathlib
import secrets
import sys

NAME = "homeradar-kit.json"
PORT = 8099
OWN_ADDRESS = "10.42.0.1"
# No letters or digits that look alike: people may have to type these.
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"


def new_kit():
    pick = lambda n: "".join(secrets.choice(LETTERS) for _ in range(n))
    code = lambda n: base64.urlsafe_b64encode(secrets.token_bytes(n)).decode().rstrip("=")
    return {"id": code(12), "setup": code(16), "name": f"homeradar-{pick(5)}", "password": "-".join(pick(4) for _ in range(3))}


def setup_link(kit):
    return f"homeradar://setup?v=1&b={kit['id']}&h={kit['name']}.local,{OWN_ADDRESS}&p={PORT}&s={kit['setup']}"


def wifi_name(kit):
    return "HomeRadar " + kit["name"].removeprefix("homeradar-")


def wifi_link(kit):
    return f"WIFI:T:WPA;S:{wifi_name(kit)};P:{kit['password']};;"


def sticker(kit):
    """80 × 50 mm: two codes, and what's in the first in words."""
    import segno

    def code(text, x):
        matrix = [list(row) for row in segno.make(text, error="m", micro=False).matrix]
        size = 30 / len(matrix)
        path = "".join(f"M{c} {r}h1v1h-1z" for r, row in enumerate(matrix) for c, dark in enumerate(row) if dark)
        return f'<path transform="translate({x} 11) scale({size:.5f})" shape-rendering="crispEdges" d="{path}"/>'

    def text(x, y, size, words, weight="normal"):
        return f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" text-anchor="middle">{words}</text>'

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="50mm" viewBox="0 0 80 50" font-family="Helvetica, Arial, sans-serif">'
        '<rect width="80" height="50" fill="#fff"/>'
        + text(21, 7, 3.2, "1. Join its Wi-Fi", "bold") + text(59, 7, 3.2, "2. Set it up", "bold")
        + code(wifi_link(kit), 6) + code(setup_link(kit), 44)
        + text(21, 45, 2.6, wifi_name(kit)) + text(21, 48.2, 2.6, kit["password"])
        + text(59, 45, 2.6, "With a network cable,") + text(59, 48.2, 2.6, "start here")
        + "</svg>\n"
    )


def write(path, text):
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as out:
        out.write(text)
        out.flush()
        os.fsync(out.fileno())


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("card", type=pathlib.Path, help="the BOOTCONFIG drive")
    parser.add_argument("--stickers", type=pathlib.Path, default=pathlib.Path("stickers"))
    options = parser.parse_args()
    if not (options.card / "autoboot.txt").is_file():
        sys.exit("That isn't a HomeRadar card. Look for the drive called BOOTCONFIG.")
    if (options.card / NAME).exists():
        sys.exit("This card has its setup code already. Use its sticker, or write the card again.")
    kit = new_kit()
    picture = sticker(kit)
    options.stickers.mkdir(parents=True, exist_ok=True)
    target = options.stickers / f"{kit['name']}.svg"
    # The sticker first: a card whose sticker got lost is no use.
    write(target, picture)
    write(options.card / NAME, json.dumps(kit))
    print(f"Done. Print {target}, stick it on this kit's Pi, then delete the picture.\nEject the card before taking it out.")


if __name__ == "__main__":
    main()
