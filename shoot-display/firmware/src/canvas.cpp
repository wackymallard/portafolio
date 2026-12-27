#include "canvas.h"

#include <math.h>
#include <string.h>

/** Takes the next character from UTF-8 text. Returns 0 for one to skip, such as an emoji. */
static uint32_t takeCharacter(const std::string& s, size_t& i) {
  const uint8_t first = s[i++];
  int more = first < 0x80 ? 0 : first >= 0xF0 ? 3 : first >= 0xE0 ? 2 : first >= 0xC0 ? 1 : -1;
  if (more < 0) return 0;
  uint32_t code = more ? first & (0x3F >> more) : first;
  while (more-- && i < s.size() && (s[i] & 0xC0) == 0x80) code = code << 6 | (s[i++] & 0x3F);
  switch (code) {
    case '\n': case '\r': case '\t': case 0xA0: case 0x2009: case 0x202F: return ' ';
    case 0x2018: case 0x2019: return '\'';
    case 0x201C: case 0x201D: return '"';
    case 0x2010: case 0x2011: case 0x2013: case 0x2014: case 0x2212: return '-';
    default: return code < 0x20 || code > 0xFF ? 0 : code;
  }
}

static const Glyph* findGlyph(const Font& font, uint32_t code) {
  int low = 0, high = font.count - 1;
  while (low <= high) {
    const int middle = (low + high) / 2;
    if (font.glyphs[middle].code == code) return &font.glyphs[middle];
    if (font.glyphs[middle].code < code) low = middle + 1; else high = middle - 1;
  }
  return nullptr;
}

void Canvas::clear() { memset(bits, 0xFF, sizeof bits); }

bool Canvas::isBlack(int x, int y) const { return !(bits[(y * WIDTH + x) / 8] & (0x80 >> (x & 7))); }

void Canvas::dot(int x, int y, Ink ink) {
  if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
  uint8_t& byte = bits[(y * WIDTH + x) / 8];
  const uint8_t bit = 0x80 >> (x & 7);
  if (ink == WHITE) byte |= bit; else byte &= ~bit;
}

void Canvas::box(int x, int y, int w, int h, Ink ink, int radius) {
  for (int j = 0; j < h; j++) {
    for (int i = 0; i < w; i++) {
      const float dx = fmaxf(fmaxf(radius - (i + 0.5f), i + 0.5f - (w - radius)), 0);
      const float dy = fmaxf(fmaxf(radius - (j + 0.5f), j + 0.5f - (h - radius)), 0);
      if (dx * dx + dy * dy <= radius * radius) dot(x + i, y + j, ink);
    }
  }
}

void Canvas::disc(int x, int y, int radius, Ink ink) {
  for (int j = -radius; j <= radius; j++) {
    for (int i = -radius; i <= radius; i++) {
      if (i * i + j * j <= radius * radius + radius / 2) dot(x + i, y + j, ink);
    }
  }
}

void Canvas::line(float x0, float y0, float x1, float y1, float thickness, Ink ink) {
  const float half = thickness / 2, dx = x1 - x0, dy = y1 - y0, length = dx * dx + dy * dy;
  for (int y = floorf(fminf(y0, y1) - half); y <= ceilf(fmaxf(y0, y1) + half); y++) {
    for (int x = floorf(fminf(x0, x1) - half); x <= ceilf(fmaxf(x0, x1) + half); x++) {
      const float along = length ? fminf(fmaxf(((x - x0) * dx + (y - y0) * dy) / length, 0), 1) : 0;
      const float ex = x - x0 - along * dx, ey = y - y0 - along * dy;
      if (ex * ex + ey * ey <= half * half) dot(x, y, ink);
    }
  }
}

int Canvas::measure(const Font& font, const std::string& s) {
  int width = 0;
  for (size_t i = 0; i < s.size();) {
    const Glyph* glyph = findGlyph(font, takeCharacter(s, i));
    if (glyph) width += glyph->advance;
  }
  return width;
}

std::string Canvas::fit(const Font& font, const std::string& s, int room) {
  if (measure(font, s) <= room) return s;
  std::string kept;
  size_t end = 0;
  for (size_t i = 0; i < s.size();) {
    takeCharacter(s, i);
    if (measure(font, s.substr(0, i) + "...") > room) break;
    end = i;
  }
  while (end && s[end - 1] == ' ') end--;
  return s.substr(0, end) + "...";
}

int Canvas::text(const Font& font, int x, int y, const std::string& s, int room, Ink ink) {
  const std::string shown = fit(font, s, room);
  for (size_t i = 0; i < shown.size();) {
    const Glyph* glyph = findGlyph(font, takeCharacter(shown, i));
    if (!glyph) continue;
    const int rowBytes = (glyph->width + 7) / 8;
    for (int row = 0; row < glyph->height; row++) {
      for (int column = 0; column < glyph->width; column++) {
        if (font.bits[glyph->offset + row * rowBytes + column / 8] & (0x80 >> (column & 7))) {
          dot(x + glyph->left + column, y + glyph->top + row, ink);
        }
      }
    }
    x += glyph->advance;
  }
  return x;
}

int Canvas::textRight(const Font& font, int right, int y, const std::string& s, int room, Ink ink) {
  return text(font, right - measure(font, fit(font, s, room)), y, s, room, ink);
}

int Canvas::textCenter(const Font& font, int middle, int y, const std::string& s, int room, Ink ink) {
  return text(font, middle - measure(font, fit(font, s, room)) / 2, y, s, room, ink);
}
