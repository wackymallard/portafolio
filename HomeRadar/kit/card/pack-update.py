#!/usr/bin/env python3
"""Makes a signed update out of a built card, for kits that are already in use.

Once, on your own computer, and keep update-private.pem somewhere safe and off
the internet. Whoever has it can put their own software on every kit; without
it, no kit can be updated again:

  openssl genpkey -algorithm ed25519 -out update-private.pem
  openssl pkey -in update-private.pem -pubout -out kit/card/update-key.pem

Then for each version:

  python3 kit/card/pack-update.py <build>/update-parts --key update-private.pem --out update-1.1.0/

and put that folder's files at the web address the cards were built with.
"""
import argparse
import base64
import gzip
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile


def sign(text, key):
    with tempfile.TemporaryDirectory() as folder:
        source, proof = pathlib.Path(folder, "text"), pathlib.Path(folder, "proof")
        source.write_bytes(text)
        subprocess.run(["openssl", "pkeyutl", "-sign", "-inkey", str(key), "-rawin", "-in", str(source), "-out", str(proof)], check=True)
        return proof.read_bytes()


def pack(parts, key, out):
    version = json.loads((parts / "card.json").read_text())["version"]
    if not re.fullmatch(r"\d{1,5}(\.\d{1,5}){2}", version):
        sys.exit("The card's version should look like 1.2.0.")
    out.mkdir(parents=True, exist_ok=True)
    files = {}
    for part in ("boot", "system"):
        source, name = parts / f"{part}.img", f"{part}-{version}.img.gz"
        digest = hashlib.sha256()
        with open(source, "rb") as data:
            while block := data.read(1 << 20):
                digest.update(block)
        with open(source, "rb") as data, open(out / name, "wb") as raw, gzip.GzipFile("", "wb", 6, raw, mtime=0) as packed:
            shutil.copyfileobj(data, packed, 1 << 20)
        files[part] = {"name": name, "size": source.stat().st_size, "sha256": digest.hexdigest()}
    signed = json.dumps({"product": "homeradar-card", "board": "pi5", "version": version, "files": files})
    letter = {"signed": signed, "signature": base64.b64encode(sign(signed.encode(), key)).decode()}
    (out / "homeradar-card.json").write_text(json.dumps(letter))
    return version


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("parts", type=pathlib.Path)
    parser.add_argument("--key", type=pathlib.Path, required=True)
    parser.add_argument("--out", type=pathlib.Path, required=True)
    options = parser.parse_args()
    print(f"Update {pack(options.parts, options.key, options.out)} is in {options.out}. Put homeradar-card.json online last.")
