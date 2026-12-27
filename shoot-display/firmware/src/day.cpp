#include "day.h"

#include <ArduinoJson.h>

static std::string text(JsonVariantConst value) {
  const char* s = value.as<const char*>();
  return s ? s : "";
}

static Weather readWeather(JsonVariantConst from) {
  Weather weather;
  weather.known = from.is<JsonObjectConst>();
  weather.icon = text(from["icon"]);
  weather.text = text(from["text"]);
  weather.temp = text(from["temp"]);
  weather.rain = text(from["rain"]);
  weather.wind = text(from["wind"]);
  weather.at = text(from["at"]);
  return weather;
}

int Day::next(int64_t now) const {
  for (size_t i = 0; i < shoots.size(); i++) {
    if (shoots[i].start > now) return i;
  }
  return -1;
}

bool readDay(const char* json, size_t length, Day& day, std::string& problem) {
  JsonDocument page;
  // Google answers with a web page, not JSON, when the address is wrong or not public.
  if (deserializeJson(page, json, length) || !page["v"].is<int>()) {
    problem = "The feed's address is wrong, or it isn't open to anyone.";
    return false;
  }
  const std::string error = text(page["error"]);
  if (error == "key") {
    problem = "The feed didn't accept FEED_KEY.";
    return false;
  }
  if (!error.empty() || page["v"].as<int>() != 1) {
    problem = "The feed failed. Its log is under Executions in Apps Script.";
    return false;
  }

  Day read;
  read.now = page["now"];
  read.until = page["until"];
  read.clock = text(page["clock"]);
  read.title = text(page["title"]);
  read.golden = text(page["golden"]);
  read.weather = readWeather(page["weather"]);
  read.upcomingWhen = text(page["upcoming"]["when"]);
  read.upcomingName = text(page["upcoming"]["name"]);
  for (JsonObjectConst from : page["shoots"].as<JsonArrayConst>()) {
    Shoot shoot;
    shoot.start = from["start"];
    shoot.end = from["end"];
    shoot.time = text(from["time"]);
    shoot.length = text(from["length"]);
    shoot.name = text(from["name"]);
    shoot.detail = text(from["detail"]);
    shoot.leave = text(from["leave"]);
    shoot.drive = text(from["drive"]);
    shoot.note = text(from["note"]);
    shoot.tight = from["tight"];
    shoot.weather = readWeather(from["weather"]);
    read.shoots.push_back(shoot);
  }
  day = read;
  return true;
}
