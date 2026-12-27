// Shows today's shoots, drives and weather on a 7.5 inch e-ink panel.
//
// One task fetches the feed, so a slow network never holds up the button. The main loop
// owns the panel: it draws a page whenever what's on it would change.

#include <Arduino.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <sys/time.h>

#include "config.h"
#include "google_roots.h"
#include "screens.h"

#ifdef PANEL_GDEY075T7
#include <gdey/GxEPD2_750_GDEY075T7.h>
typedef GxEPD2_750_GDEY075T7 Panel;
#else
#include <epd/GxEPD2_750_T7.h>
typedef GxEPD2_750_T7 Panel;
#endif

static const int PIN_BOOT = 0;  // The board's own BOOT button also turns the page.
static const uint32_t HOLD_MS = 1000, BOUNCE_MS = 40;
static const uint32_t LOOK_AGAIN_MS = 30 * 1000;  // How often to check if the page has changed.
static const int QUICK_UPDATES = 8;               // Then a full update, to clear any ghosts.

static SPIClass bus(HSPI);
static Panel panel(PIN_CS, PIN_DC, PIN_RST, PIN_BUSY);
static Canvas* canvas;

// Fetching

struct Answer {
  bool ok = false;
  Day day;
  std::string title, problem;
};

static QueueHandle_t answers;
static TaskHandle_t fetcher;

static Answer* fail(Answer* answer, const char* title, const std::string& problem) {
  answer->title = title;
  answer->problem = problem;
  return answer;
}

static Answer* fetch() {
  Answer* answer = new Answer;
  for (int i = 0; WiFi.status() != WL_CONNECTED; i++) {
    if (i == 200) {
      WiFi.disconnect();
      WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
      return fail(answer, "Can't join your Wi-Fi",
                  "Check WIFI_NAME and WIFI_PASSWORD in config.h. The board only joins 2.4 GHz networks.");
    }
    delay(100);
  }

  WiFiClientSecure client;
  client.setCACert(GOOGLE_ROOTS);
  HTTPClient http;
  http.setTimeout(30 * 1000);
  // Apps Script always answers from a second address.
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (!http.begin(client, FEED_URL "?key=" FEED_KEY)) {
    return fail(answer, "Can't open the feed", "Check FEED_URL in config.h.");
  }
  const int code = http.GET();
  if (code < 0 || code == 429 || code >= 500) {
    const String reason = code < 0 ? HTTPClient::errorToString(code) : "error " + String(code);
    http.end();
    return fail(answer, "Can't reach the feed", std::string("Google didn't answer: ") + reason.c_str() + ". Trying again soon.");
  }
  const String body = http.getString();
  http.end();
  answer->title = "Can't read the feed";
  answer->ok = readDay(body.c_str(), body.length(), answer->day, answer->problem);
  return answer;
}

static void fetchForever(void*) {
  int failures = 0;
  while (true) {
    Answer* answer = fetch();
    failures = answer->ok ? 0 : failures + 1;
    Serial.println(answer->ok ? "Feed read" : (answer->title + ": " + answer->problem).c_str());
    xQueueSend(answers, &answer, portMAX_DELAY);
    // After a failure, try again in 1, 2, 4 and then every 8 minutes.
    const int minutes = failures ? min(1 << min(failures - 1, 3), REFRESH_MINUTES) : REFRESH_MINUTES;
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(minutes * 60 * 1000));  // A long press ends the wait.
  }
}

// The button. An interrupt counts presses, so none is lost while the panel updates.

static volatile int presses = 0;
static volatile uint32_t lastChange = 0;

static bool isPressed() { return digitalRead(PIN_BUTTON) == LOW || digitalRead(PIN_BOOT) == LOW; }

static void IRAM_ATTR onChange() {
  const uint32_t now = millis();
  if (now - lastChange > BOUNCE_MS && isPressed()) presses = presses + 1;
  lastChange = now;
}

// The panel

static uint32_t shownHash = 0;
static int quickUpdates = QUICK_UPDATES;  // The first update is a full one.

static uint32_t hash(const uint8_t* bytes, size_t length) {
  uint32_t h = 2166136261u;
  for (size_t i = 0; i < length; i++) h = (h ^ bytes[i]) * 16777619u;
  return h;
}

/** Puts the canvas on the panel, unless it's already there. */
static void show(bool full) {
  const uint32_t h = hash(canvas->bits, sizeof canvas->bits);
  if (h == shownHash && !full) return;
  full = full || quickUpdates >= QUICK_UPDATES;
  if (full) panel.writeImageForFullRefresh(canvas->bits, 0, 0, WIDTH, HEIGHT);
  else panel.writeImage(canvas->bits, 0, 0, WIDTH, HEIGHT);
  panel.refresh(!full);
  panel.writeImageAgain(canvas->bits, 0, 0, WIDTH, HEIGHT);
  panel.powerOff();  // The picture stays, and the panel isn't left under high voltage.
  quickUpdates = full ? 0 : quickUpdates + 1;
  shownHash = h;
}

void setup() {
  Serial.begin(115200);
  canvas = new Canvas;

  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  attachInterrupt(PIN_BUTTON, onChange, CHANGE);
  attachInterrupt(PIN_BOOT, onChange, CHANGE);

  bus.begin(PIN_CLK, -1, PIN_DIN, PIN_CS);
  panel.selectSPI(bus, SPISettings(4000000, MSBFIRST, SPI_MODE0));
  // Waveshare's boards need a short reset pulse.
  panel.init(0, true, 2, false);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  answers = xQueueCreate(1, sizeof(Answer*));
  xTaskCreatePinnedToCore(fetchForever, "fetch", 16 * 1024, nullptr, 1, &fetcher, 0);
}

void loop() {
  static Day day;
  static bool haveDay = false;
  static int page = DAY_PAGE;
  static uint32_t lastLook = 0;
  bool look = millis() - lastLook > LOOK_AGAIN_MS, full = false;

  Answer* answer;
  if (xQueueReceive(answers, &answer, 0)) {
    if (answer->ok) {
      // The feed carries the time, so the display needs no clock or time zone of its own.
      const timeval now = {(time_t)answer->day.now, 0};
      settimeofday(&now, nullptr);
      full = haveDay && answer->day.title != day.title;
      day = answer->day;
      haveDay = true;
      look = true;
    } else if (!haveDay) {
      drawMessage(*canvas, answer->title, answer->problem);
      show(false);
    }
    delete answer;
  }

  if (const int count = presses) {
    const uint32_t start = millis();
    while (isPressed() && millis() - start < HOLD_MS) delay(5);
    if (isPressed()) {
      xTaskNotifyGive(fetcher);
      full = true;  // Clears ghosts, and shows that the press was felt.
    } else {
      page = (page + count) % PAGE_COUNT;
    }
    presses = presses - count;
    look = true;
  }

  if (look && haveDay) {
    drawPage(*canvas, day, (Page)page, time(nullptr));
    show(full);
    lastLook = millis();
  }
  delay(10);
}
