#pragma once
// Copy this file to config.h, then fill it in. Git ignores config.h, so your password stays here.

#define WIFI_NAME "your network"  // 2.4 GHz only
#define WIFI_PASSWORD "your password"

// From Deploy > New deployment in Apps Script. It ends in /exec.
#define FEED_URL "https://script.google.com/macros/s/XXXX/exec"
// From the log after you run setUp in Apps Script.
#define FEED_KEY "XXXX"

#define REFRESH_MINUTES 10

// The page button joins this pin to ground.
#define PIN_BUTTON 33

// The panel's pins on Waveshare's E-Paper ESP32 Driver Board. Another board needs its own.
#define PIN_BUSY 25
#define PIN_RST 26
#define PIN_DC 27
#define PIN_CS 15
#define PIN_CLK 13
#define PIN_DIN 14

// Uncomment if page turns leave ghosts or look faint. Newer 7.5 inch V2 panels are a GDEY075T7.
// #define PANEL_GDEY075T7
