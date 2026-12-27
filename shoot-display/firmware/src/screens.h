#pragma once
#include "canvas.h"
#include "day.h"

enum Page { DAY_PAGE, NEXT_PAGE, WEATHER_PAGE, PAGE_COUNT };

/** Draws a page as it should look at `now`, in seconds since 1970. */
void drawPage(Canvas& canvas, const Day& day, Page page, int64_t now);

/** A plain message, for when there's no day to show. */
void drawMessage(Canvas& canvas, const std::string& title, const std::string& text);
