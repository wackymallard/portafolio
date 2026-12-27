// Draws the pages on a computer, and checks the parts that a picture can't.
#include "../firmware/src/screens.h"

#include <cassert>
#include <cstdio>
#include <fstream>
#include <sstream>

static Canvas canvas;

static std::string load(const std::string& path) {
  std::ifstream file(path);
  std::stringstream all;
  all << file.rdbuf();
  return all.str();
}

static void save(const std::string& path) {
  std::ofstream file(path, std::ios::binary);
  file << "P4\n" << WIDTH << " " << HEIGHT << "\n";
  for (uint8_t byte : canvas.bits) file.put(~byte);
}

static Day read(const std::string& name) {
  const std::string json = load("build/" + name + ".json");
  Day day;
  std::string problem;
  assert(readDay(json.data(), json.size(), day, problem));
  return day;
}

static std::string problemWith(const std::string& json) {
  Day day;
  std::string problem;
  assert(!readDay(json.data(), json.size(), day, problem));
  return problem;
}

int main() {
  // The feed's answers.
  assert(problemWith("{\"v\":1,\"error\":\"key\"}").find("FEED_KEY") != std::string::npos);
  assert(problemWith("{\"v\":1,\"error\":\"feed\"}").find("Executions") != std::string::npos);
  assert(problemWith("<!DOCTYPE html><title>Sign in</title>").find("address") != std::string::npos);
  assert(problemWith("").find("address") != std::string::npos);

  // Text.
  assert(Canvas::measure(NAME, "Pe\u00f1alver") > Canvas::measure(NAME, "Pealver"));
  assert(Canvas::measure(NAME, "Roof \U0001F3D9") == Canvas::measure(NAME, "Roof "));
  assert(Canvas::measure(NAME, "\u201cA\u201d \u2013 B") == Canvas::measure(NAME, "\"A\" - B"));
  assert(Canvas::measure(NAME, "bad \xC3") == Canvas::measure(NAME, "bad "));
  for (int room = 60; room < 400; room += 7) {
    const std::string s = Canvas::fit(NAME, "1847 Whispering Pines Boulevard \u00d1", room);
    assert(Canvas::measure(NAME, s) <= room);
  }

  // Which shoot is next.
  Day day = read("day");
  assert(day.shoots.size() == 3);
  assert(day.next(day.now) == 0);
  assert(day.next(day.shoots[0].start) == 1);
  assert(day.next(day.shoots[2].start) == -1);

  const char* pages[] = {"day", "next", "weather"};
  const struct { const char* feed; const char* name; int64_t later; } looks[] = {
    {"day", "day", 0}, {"day", "midday", 4 * 3600}, {"day", "evening", 14 * 3600}, {"empty", "empty", 0}, {"busy", "busy", 0},
  };
  for (const auto& look : looks) {
    const Day at = read(look.feed);
    for (int page = 0; page < PAGE_COUNT; page++) {
      drawPage(canvas, at, (Page)page, at.now + look.later);
      save(std::string("build/") + look.name + "-" + pages[page] + ".pbm");
    }
  }
  drawPage(canvas, day, NEXT_PAGE, day.until + 3600);
  save("build/overnight.pbm");
  Day bare = read("day");
  bare.weather = Weather();
  bare.golden = "";
  for (Shoot& shoot : bare.shoots) shoot.weather = Weather();
  drawPage(canvas, bare, DAY_PAGE, bare.now);
  save("build/bare-day.pbm");
  drawMessage(canvas, "Can't join your Wi-Fi", "Check WIFI_NAME and WIFI_PASSWORD in config.h. The board only joins 2.4 GHz networks.");
  save("build/message.pbm");
  puts("screens ok");
}
