#pragma once
#include <stdint.h>

#include <string>

#include "fonts.h"

const int WIDTH = 800, HEIGHT = 480;

/** A black-and-white picture in the panel's own format: 1 bit a pixel, 1 is white. */
class Canvas {
 public:
  enum Ink { BLACK, WHITE };
  uint8_t bits[WIDTH * HEIGHT / 8];

  void clear();
  bool isBlack(int x, int y) const;

  void box(int x, int y, int w, int h, Ink ink = BLACK, int radius = 0);
  void disc(int x, int y, int radius, Ink ink = BLACK);
  /** A line with round ends. */
  void line(float x0, float y0, float x1, float y1, float thickness, Ink ink = BLACK);

  /** Draws from x, with the baseline at y. Cuts the text to fit `room` and ends it with dots. Returns the end. */
  int text(const Font& font, int x, int y, const std::string& s, int room = WIDTH, Ink ink = BLACK);
  int textRight(const Font& font, int right, int y, const std::string& s, int room = WIDTH, Ink ink = BLACK);
  int textCenter(const Font& font, int middle, int y, const std::string& s, int room = WIDTH, Ink ink = BLACK);

  static int measure(const Font& font, const std::string& s);
  static std::string fit(const Font& font, const std::string& s, int room);

 private:
  void dot(int x, int y, Ink ink);
};
