#pragma once
#include <stdint.h>

#include <string>
#include <vector>

struct Weather {
  bool known = false;
  std::string icon, text, temp, rain, wind, at;
};

struct Shoot {
  int64_t start = 0, end = 0;
  std::string time, length, name, detail, leave, drive, note;
  bool tight = false;
  Weather weather;
};

/** One day, as the feed last described it. */
struct Day {
  int64_t now = 0;    // when the feed was made, in seconds since 1970
  int64_t until = 0;  // the midnight that ends the day
  std::string clock, title, golden;
  std::vector<Shoot> shoots;
  Weather weather;
  std::string upcomingWhen, upcomingName;

  /** The first shoot that hasn't started, or -1. */
  int next(int64_t now) const;
};

/** Reads the feed's page. On failure returns false and says why in `problem`. */
bool readDay(const char* json, size_t length, Day& day, std::string& problem);
