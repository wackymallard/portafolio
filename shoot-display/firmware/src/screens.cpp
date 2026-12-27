#include "screens.h"

#include <ctype.h>
#include <math.h>

#include <algorithm>

typedef Canvas::Ink Ink;
static const Ink BLACK = Canvas::BLACK, WHITE = Canvas::WHITE;

static const int LEFT = 26, RIGHT = WIDTH - 26;
static const int STALE_AFTER = 60 * 60;

// Icons. Each is centered on x, y and about 2 * r across.

static Ink other(Ink ink) { return ink == BLACK ? WHITE : BLACK; }

static void drawSun(Canvas& c, float x, float y, float r, Ink ink, bool behindCloud = false) {
  c.disc(x, y, r * 0.5f, ink);
  for (int i = 0; i < 8; i++) {
    if (behindCloud && i >= 1 && i <= 4) continue;  // the rays that point down or left
    const float a = i * M_PI / 4;
    c.line(x + cosf(a) * r * 0.72f, y + sinf(a) * r * 0.72f, x + cosf(a) * r, y + sinf(a) * r, r * 0.13f, ink);
  }
}

static void drawCloud(Canvas& c, float x, float y, float r, Ink ink) {
  // The first pass leaves a gap round the cloud, so it stands clear of what's behind it.
  for (int pass = 0; pass < 2; pass++) {
    const Ink now = pass ? ink : other(ink);
    const float gap = pass ? 0 : r * 0.12f;
    c.disc(x - r * 0.52f, y + r * 0.14f, r * 0.36f + gap, now);
    c.disc(x - r * 0.05f, y - r * 0.16f, r * 0.5f + gap, now);
    c.disc(x + r * 0.55f, y + r * 0.12f, r * 0.38f + gap, now);
    c.box(x - r * 0.52f - gap, y + r * 0.1f, r * 1.07f + 2 * gap, r * 0.4f + gap + 1, now);
  }
}

static void drawIcon(Canvas& c, const std::string& icon, float x, float y, float r, Ink ink) {
  if (icon == "clear") return drawSun(c, x, y, r, ink);
  if (icon == "moon") {
    c.disc(x, y, r * 0.72f, ink);
    c.disc(x + r * 0.36f, y - r * 0.26f, r * 0.6f, other(ink));
    return;
  }
  if (icon == "partly") {
    drawSun(c, x + r * 0.36f, y - r * 0.34f, r * 0.72f, ink, true);
    return drawCloud(c, x - r * 0.12f, y + r * 0.3f, r * 0.84f, ink);
  }
  if (icon == "cloud") return drawCloud(c, x, y, r, ink);
  drawCloud(c, x, y - r * 0.26f, r * 0.88f, ink);
  const float top = y + r * 0.42f;
  for (int i = -1; i <= 1; i++) {
    const float at = x + i * r * 0.44f;
    if (icon == "rain") c.line(at + r * 0.08f, top, at - r * 0.1f, top + r * 0.42f, r * 0.12f, ink);
    if (icon == "snow") c.disc(at, top + r * (i ? 0.1f : 0.32f), r * 0.1f, ink);
    if (icon == "fog") c.line(x - r * 0.7f, top + r * (i + 1) * 0.2f, x + r * 0.7f, top + r * (i + 1) * 0.2f, r * 0.09f, ink);
  }
  if (icon == "storm") {
    c.line(x + r * 0.12f, top - r * 0.06f, x - r * 0.14f, top + r * 0.24f, r * 0.13f, ink);
    c.line(x - r * 0.14f, top + r * 0.24f, x + r * 0.14f, top + r * 0.24f, r * 0.13f, ink);
    c.line(x + r * 0.14f, top + r * 0.24f, x - r * 0.1f, top + r * 0.56f, r * 0.13f, ink);
  }
}

static void drawCar(Canvas& c, int x, int y) {
  c.box(x - 8, y - 9, 16, 9, BLACK, 4);
  c.box(x - 5, y - 6, 4, 4, WHITE);
  c.box(x + 1, y - 6, 4, 4, WHITE);
  c.box(x - 13, y - 2, 26, 8, BLACK, 3);
  for (int side = -1; side <= 1; side += 2) {
    c.disc(x + side * 7, y + 6, 4, WHITE);
    c.disc(x + side * 7, y + 6, 3, BLACK);
  }
}

/** "Some cloud, rain 10%, wind 9 km/h" */
static std::string weatherLine(const Weather& weather) {
  std::string line = weather.text;
  for (std::string part : {weather.rain, weather.wind}) {
    if (part.empty()) continue;
    part[0] = tolower(part[0]);
    line += ", " + part;
  }
  return line;
}

static std::string count(size_t n) { return std::to_string(n) + (n == 1 ? " shoot" : " shoots"); }

/** Large figures, with any "am" or "pm" after them in a font that has letters. */
static void drawFigures(Canvas& c, const Font& font, const Font& letters, int x, int y, const std::string& s) {
  const size_t space = s.find(' ');
  const int end = c.text(font, x, y, s.substr(0, space));
  if (space != std::string::npos) c.text(letters, end + 8, y, s.substr(space + 1));
}

static void drawStale(Canvas& c, const Day& day) {
  const std::string s = "Not updated since " + day.clock;
  c.box(LEFT, 452, Canvas::measure(SMALL, s) + 20, 26, BLACK, 5);
  c.text(SMALL, LEFT + 10, 472, s, WIDTH, WHITE);
}

/** Marks a drive that would have to start before the last shoot ends. */
static void drawTight(Canvas& c, int x, int y) {
  c.box(x, y - 18, Canvas::measure(SMALL, "Tight") + 16, 24, BLACK, 5);
  c.text(SMALL, x + 8, y, "Tight", WIDTH, WHITE);
}

/** Draws words over as many lines as they need. Returns the last line's baseline. */
static int drawWrapped(Canvas& c, const Font& font, int x, int y, int step, const std::string& text, int room) {
  std::string line;
  for (size_t i = 0; i < text.size();) {
    const size_t end = std::min(text.find(' ', i), text.size());
    const std::string word = text.substr(i, end - i), longer = line.empty() ? word : line + " " + word;
    if (!line.empty() && Canvas::measure(font, longer) > room) {
      c.text(font, x, y, line, room);
      y += step;
      line = word;
    } else {
      line = longer;
    }
    i = end + 1;
  }
  c.text(font, x, y, line, room);
  return y;
}

// The day: shoots down a line on the left, weather on the right.

static void drawRow(Canvas& c, const Shoot& shoot, int y, int pitch, bool isNext, bool isPast, int right) {
  const int line = 188, words = 214, room = right - words;
  const bool roomy = pitch > 100;
  const int drive = y + (roomy ? 24 : 19), main = drive + (roomy ? 44 : 35), detail = main + (roomy ? 27 : 23);

  c.box(line - 1, y, 3, pitch);
  if (!shoot.leave.empty()) c.text(SMALL, LEFT, drive, "Leave " + shoot.leave, line - LEFT - 18);
  if (!shoot.drive.empty()) {
    c.box(line - 16, drive - 18, 33, 25, WHITE);
    drawCar(c, line, drive - 6);
  }
  int end = c.text(SMALL, words, drive, shoot.drive.empty() ? shoot.note : shoot.drive, room);
  if (shoot.tight) drawTight(c, end + 10, drive);

  c.text(NAME, LEFT, main, shoot.time, line - LEFT - 14);
  c.disc(line, main - 10, 13, WHITE);
  c.disc(line, main - 10, isPast ? 6 : 10);
  if (!isNext && !isPast) c.disc(line, main - 10, 4, WHITE);
  // A long name, such as a street address, gets smaller letters.
  const Font& font = Canvas::measure(NAME, shoot.name) > room ? BODY : NAME;
  end = c.text(font, words, main, shoot.name, room);
  if (isPast) c.line(words, main - 9, end, main - 9, 3);
  c.text(SMALL, LEFT, detail, shoot.length, line - LEFT - 14);
  c.text(SMALL, words, detail, shoot.detail, room);
}

static void drawDayPage(Canvas& c, const Day& day, int64_t now) {
  const int column = 548, right = 524;
  const Weather& weather = day.weather;
  const bool hasSide = weather.known || !day.golden.empty();
  const int edge = hasSide ? right : RIGHT;

  const int room = edge - LEFT;
  const std::string total = day.shoots.empty() ? "" : count(day.shoots.size());
  c.text(TITLE, LEFT, 56, day.title, room - 130);
  c.textRight(BODY, edge, 56, total);
  c.box(LEFT, 72, room, 4);

  if (day.shoots.empty()) {
    c.text(TITLE, LEFT, 200, "No shoots today", room);
  }
  const int next = day.next(now);
  const bool done = !day.shoots.empty() && next < 0 && now >= day.shoots.back().end;

  // Up to four fit. On a busier day the list moves down as shoots finish.
  const int all = day.shoots.size(), shown = std::min(all, 4);
  const int first = std::max(0, std::min((next < 0 ? all : next) - 1, all - shown));
  const int hidden = all - shown;
  const int pitch = shown > 3 ? 90 : 122;
  int y = 84;
  for (int i = first; i < first + shown; i++, y += pitch) {
    drawRow(c, day.shoots[i], y, pitch, i == next, now >= day.shoots[i].end, edge);
  }
  if (shown) {
    // End the line at the last shoot.
    const int last = y - pitch + (pitch > 100 ? 68 : 54) - 10;
    c.box(187, last + 14, 3, y - last - 14, WHITE);
  }

  if ((day.shoots.empty() || (done && shown < 3)) && !day.upcomingName.empty()) {
    const int top = day.shoots.empty() ? 262 : 372;
    c.text(BODY, LEFT, top, "Next: " + day.upcomingWhen, room);
    c.text(NAME, LEFT, top + 38, day.upcomingName, room);
  } else if (hidden) {
    c.textRight(SMALL, edge, 468, "+" + std::to_string(hidden) + " more today");
  }

  if (hasSide) {
    const int w = RIGHT - column, middle = column + w / 2, inner = w - 24;
    c.box(column, 24, w, HEIGHT - 48, BLACK, 16);
    if (weather.known) {
      c.textCenter(SMALL, middle, 56, weather.at, inner, WHITE);
      drawIcon(c, weather.icon, middle, 108, 42, WHITE);
      // Leave the degree sign out of the centering, so the figures sit in the middle.
      const std::string figures = weather.temp.substr(0, weather.temp.find("\u00b0"));
      const int x = std::min(middle - Canvas::measure(TEMP, figures) / 2, column + w - 12 - Canvas::measure(TEMP, weather.temp));
      c.text(TEMP, x, 226, weather.temp, WIDTH, WHITE);
      c.textCenter(BODY, middle, 262, weather.text, inner, WHITE);
    }
    if (!day.golden.empty()) {
      c.box(column + 24, 284, w - 48, 2, WHITE);
      c.textCenter(SMALL, middle, 318, "Golden hour", inner, WHITE);
      c.textCenter(TITLE, middle, 358, day.golden, inner, WHITE);
    }
    if (weather.known) {
      c.textCenter(SMALL, middle, 402, weather.rain, inner, WHITE);
      c.textCenter(SMALL, middle, 430, weather.wind, inner, WHITE);
    }
  }
}

// The next shoot, with a leave time to read from across the room.

static void drawNextPage(Canvas& c, const Day& day, int64_t now) {
  const int next = day.next(now);
  if (next < 0) {
    c.box(0, 0, WIDTH, 92);
    c.text(TITLE, LEFT, 60, day.shoots.empty() ? "No shoots today" : "No more shoots today", RIGHT - LEFT, WHITE);
    if (!day.upcomingName.empty()) {
      c.text(BODY, LEFT, 200, "Next: " + day.upcomingWhen, RIGHT - LEFT);
      c.text(TITLE, LEFT, 256, day.upcomingName, RIGHT - LEFT);
    }
    return;
  }

  const Shoot& shoot = day.shoots[next];
  c.box(0, 0, WIDTH, 92);
  const int end = c.text(TITLE, LEFT, 60, shoot.time, WIDTH, WHITE);
  c.text(TITLE, end + 24, 60, shoot.name, RIGHT - end - 24, WHITE);

  const bool canLeave = !shoot.leave.empty();
  const int label = c.text(TITLE, LEFT, 158, canLeave ? "Leave" : "Starts");
  if (shoot.tight) drawTight(c, label + 16, 154);
  drawFigures(c, LEAVE, TITLE, LEFT - 6, 300, canLeave ? shoot.leave : shoot.time);

  const int column = 574, room = RIGHT - column;
  c.box(column - 24, 126, 3, 222);
  c.text(BODY, column, 146, shoot.drive.empty() ? shoot.note : shoot.drive, room);
  c.text(BODY, column, 188, shoot.length, room);
  drawWrapped(c, SMALL, column, 214, 24, shoot.detail, room);
  if (shoot.weather.known) {
    drawIcon(c, shoot.weather.icon, column + 26, 288, 26, BLACK);
    c.text(TITLE, column + 66, 301, shoot.weather.temp);
    c.text(BODY, column, 344, shoot.weather.text, room);
  }

  c.box(LEFT, 376, RIGHT - LEFT, 3);
  std::string then = "Last shoot today";
  if (next + 1 < (int)day.shoots.size()) {
    then = "Then " + day.shoots[next + 1].time + "  " + day.shoots[next + 1].name;
  }
  c.text(NAME, LEFT, 422, then, RIGHT - LEFT);
}

// The weather at each shoot.

static void drawWeatherPage(Canvas& c, const Day& day, int64_t now) {
  c.box(0, 0, WIDTH, 92);
  c.text(TITLE, LEFT, 60, day.shoots.empty() ? "Weather" : "Weather at each shoot", 540, WHITE);
  if (!day.golden.empty()) c.textRight(BODY, RIGHT, 58, "Golden " + day.golden, 230, WHITE);

  const int total = day.shoots.size(), shown = std::min(total, 4);
  if (!total) {
    if (!day.weather.known) {
      c.text(TITLE, LEFT, 200, "No forecast right now");
      return;
    }
    drawIcon(c, day.weather.icon, 150, 260, 84, BLACK);
    c.text(TEMP, 290, 260, day.weather.temp);
    c.text(BODY, 294, 312, weatherLine(day.weather), RIGHT - 294);
    return;
  }
  const int next = day.next(now);
  const int first = std::max(0, std::min(next < 0 ? total : next, total - shown));
  const int pitch = shown > 3 ? 88 : 116;
  int y = 100;
  for (int i = first; i < first + shown; i++, y += pitch) {
    const Shoot& shoot = day.shoots[i];
    const int middle = y + pitch / 2;
    if (i > first) c.box(LEFT, y, RIGHT - LEFT, 2);
    c.text(NAME, LEFT, middle + 10, shoot.time);
    c.text(NAME, 172, middle - 6, shoot.name, 380);
    if (!shoot.weather.known) {
      c.text(SMALL, 172, middle + 22, "No forecast");
      continue;
    }
    c.text(SMALL, 172, middle + 22, weatherLine(shoot.weather), 400);
    drawIcon(c, shoot.weather.icon, 626, middle, 30, BLACK);
    c.textRight(TITLE, RIGHT, middle + 13, shoot.weather.temp);
  }
}

void drawPage(Canvas& canvas, const Day& day, Page page, int64_t now) {
  const bool stale = now - day.now >= STALE_AFTER;
  if (stale && now >= day.until) {
    // Yesterday's plan could pass for today's, so don't show it.
    return drawMessage(canvas, "No plan for today yet",
                       "The last update was " + day.title + " at " + day.clock + ". Check that the Wi-Fi is on. The display keeps trying.");
  }
  canvas.clear();
  if (page == NEXT_PAGE) drawNextPage(canvas, day, now);
  else if (page == WEATHER_PAGE) drawWeatherPage(canvas, day, now);
  else drawDayPage(canvas, day, now);
  if (stale) drawStale(canvas, day);
}

void drawMessage(Canvas& canvas, const std::string& title, const std::string& text) {
  canvas.clear();
  canvas.text(TITLE, LEFT, 200, title, RIGHT - LEFT);
  drawWrapped(canvas, BODY, LEFT, 250, 32, text, RIGHT - LEFT);
}
