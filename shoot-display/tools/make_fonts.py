#!/usr/bin/env python3
"""Turns Poppins into the 1-bit fonts in firmware/src/fonts.cpp.

pip install freetype-py fonttools brotli, unpack the @fontsource/poppins npm package,
then: tools/make_fonts.py path/to/package/files > firmware/src/fonts.cpp
"""
import io
import sys

import freetype
from fontTools.ttLib import TTFont

LATIN = [chr(c) for c in range(0x20, 0x7F)] + [chr(c) for c in range(0xA1, 0x100)]
DIGITS = list("-0123456789:") + ["°"]
FONTS = [  # name, weight, pixels per em, characters
    ("SMALL", 500, 19, LATIN),
    ("BODY", 500, 23, LATIN),
    ("NAME", 600, 29, LATIN),
    ("TITLE", 600, 38, LATIN),
    ("TEMP", 600, 84, DIGITS),
    ("LEAVE", 600, 164, DIGITS),
]


def main(folder):
    print("// Made by tools/make_fonts.py from Poppins, which is under the SIL Open Font License 1.1.")
    print("// Copyright 2020 The Poppins Project Authors (https://github.com/itfoundry/Poppins)")
    print('#include "fonts.h"\n')
    for name, weight, size, characters in FONTS:
        font = TTFont(f"{folder}/poppins-latin-{weight}-normal.woff2")
        font.flavor = None
        data = io.BytesIO()
        font.save(data)
        data.seek(0)
        face = freetype.Face(data)
        face.set_pixel_sizes(0, size)
        bits, glyphs = bytearray(), []
        for character in characters:
            face.load_char(character, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_TARGET_MONO)
            bitmap, slot = face.glyph.bitmap, face.glyph
            row_bytes = (bitmap.width + 7) // 8
            glyphs.append((ord(character), len(bits), bitmap.width, bitmap.rows,
                           slot.bitmap_left, -slot.bitmap_top, round(slot.advance.x / 64)))
            for y in range(bitmap.rows):
                bits += bytes(bitmap.buffer[y * bitmap.pitch:y * bitmap.pitch + row_bytes])
        print(f"static const uint8_t {name}_BITS[] = {{")
        for i in range(0, len(bits), 24):
            print("  " + ",".join(str(b) for b in bits[i:i + 24]) + ",")
        print(f"}};\nstatic const Glyph {name}_GLYPHS[] = {{")
        for glyph in glyphs:
            print("  {" + ", ".join(map(str, glyph)) + "},")
        print(f"}};\nconst Font {name} = {{{name}_BITS, {name}_GLYPHS, {len(glyphs)}}};\n")


main(sys.argv[1])
