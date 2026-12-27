#pragma once
#include <stdint.h>

struct Glyph {
  uint16_t code;    // Unicode
  uint32_t offset;  // into the font's bits
  uint8_t width, height;
  int16_t left, top;  // from the pen, which sits on the baseline
  uint8_t advance;
};

struct Font {
  const uint8_t* bits;
  const Glyph* glyphs;  // in order of code
  uint16_t count;
};

extern const Font SMALL, BODY, NAME, TITLE;
extern const Font TEMP, LEAVE;  // Only digits, a colon, a minus and a degree sign.
