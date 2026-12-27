/**
 * Shoot display feed.
 *
 * Runs in your own Google account. Reads today's shoots from Google Calendar, works out
 * the drives with Google Maps and the weather with Open-Meteo, and hands the display a
 * small JSON page. That page has no street addresses, unless you put one in an event's title.
 */

const SETTINGS = {
  // Where you set off from. A full street address.
  home: 'YOUR HOME OR STUDIO ADDRESS',

  // Every event on a calendar with this name is a shoot.
  shootCalendar: 'Shoots',
  // On your main calendar, only events whose title has one of these words are shoots.
  // Set to [] to ignore your main calendar.
  titleWords: ['shoot', 'shoots', 'photoshoot'],

  // With a longer gap than this between shoots, you're assumed to go home in between.
  homeBetweenHours: 3,
  // Extra minutes to arrive early, taken off every "leave" time.
  arriveEarlyMinutes: 0,

  clock: 24, // or 12
  units: 'metric', // or 'imperial'

  // Open-Meteo is free for non-commercial use. For business use, put your paid key here.
  openMeteoKey: '',
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LOOK_AHEAD_DAYS = 14;

/** Run this once from the editor. It asks for permission, makes the key and shows today's page. */
function setUp() {
  if (SETTINGS.home.indexOf('YOUR HOME') === 0) throw new Error('First put your address in SETTINGS.home, near the top.');
  const store = PropertiesService.getScriptProperties();
  let key = store.getProperty('KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    store.setProperty('KEY', key);
  }
  const page = buildPage(new Date());
  console.log('FEED_KEY: ' + key);
  if (!namedCalendars().length) {
    console.log('There is no calendar named "' + SETTINGS.shootCalendar + '" yet, so only your main calendar is searched.');
  }
  console.log(JSON.stringify(page, null, 2));
}

/** Run this if the key ever leaks. The display then needs the new one from setUp. */
function forgetKey() {
  PropertiesService.getScriptProperties().deleteProperty('KEY');
}

function doGet(request) {
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  const given = request && request.parameter && request.parameter.key;
  let page;
  if (!key || given !== key) {
    page = { v: 1, error: 'key' };
  } else {
    try {
      page = buildPage(new Date());
    } catch (error) {
      console.error(error && error.stack ? error.stack : error);
      page = { v: 1, error: 'feed' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(page)).setMimeType(ContentService.MimeType.JSON);
}

function buildPage(now) {
  const zone = CalendarApp.getDefaultCalendar().getTimeZone();
  const today = startOfDay(now, zone);
  const tomorrow = startOfDay(new Date(today.getTime() + 36 * HOUR), zone);

  const shoots = findShoots(today, tomorrow);
  addDrives(shoots, now);

  const home = locate(SETTINGS.home);
  shoots.forEach(function (shoot) {
    shoot.place = (shoot.address && locate(shoot.address)) || home;
  });
  const next = shoots.find(function (shoot) { return shoot.start > now; });
  const headline = { place: (next && next.place) || home, time: next ? next.start : now };
  const forecasts = getForecasts(shoots.map(function (shoot) { return shoot.place; }).concat([headline.place]));

  const weather = forecastAt(forecasts, headline.place, headline.time);
  if (weather) weather.at = next ? 'At ' + clock(next.start, zone) : 'Now';
  const golden = headline.place && eveningGoldenHour(today, tomorrow, headline.place);

  const page = {
    v: 1,
    now: seconds(now),
    clock: clock(now, zone),
    until: seconds(tomorrow),
    title: Utilities.formatDate(now, zone, 'EEE d MMM'),
    shoots: shoots.map(function (shoot) {
      return {
        start: seconds(shoot.start),
        end: seconds(shoot.end),
        time: clock(shoot.start, zone),
        name: shoot.name,
        length: shoot.length,
        detail: shoot.detail,
        leave: shoot.leave ? clock(shoot.leave, zone) : '',
        drive: shoot.driveMinutes == null ? '' : driveText(shoot.driveMinutes),
        note: shoot.note || '',
        tight: Boolean(shoot.tight),
        weather: forecastAt(forecasts, shoot.place, shoot.start),
      };
    }),
    weather: weather,
    golden: golden ? clock(golden, zone) : '',
  };

  const upcoming = findShoots(tomorrow, new Date(tomorrow.getTime() + LOOK_AHEAD_DAYS * DAY))[0];
  if (upcoming) {
    page.upcoming = {
      when: Utilities.formatDate(upcoming.start, zone, 'EEE d MMM') + ', ' + clock(upcoming.start, zone),
      name: upcoming.name,
    };
  }
  return page;
}

// Calendar

function namedCalendars() {
  return SETTINGS.shootCalendar ? CalendarApp.getCalendarsByName(SETTINGS.shootCalendar) : [];
}

function findShoots(from, to) {
  const named = namedCalendars();
  const namedIds = named.map(function (calendar) { return calendar.getId(); });
  const main = CalendarApp.getDefaultCalendar();
  const found = [];
  named.forEach(function (calendar) {
    calendar.getEvents(from, to).forEach(function (event) { found.push(event); });
  });
  if (SETTINGS.titleWords.length && namedIds.indexOf(main.getId()) < 0) {
    main.getEvents(from, to).filter(hasShootWord).forEach(function (event) { found.push(event); });
  }

  const seen = {};
  return found
    .filter(function (event) {
      if (event.isAllDayEvent()) return false;
      if (event.getMyStatus() === CalendarApp.GuestStatus.NO) return false;
      // A shoot that began before midnight belongs to the day it started.
      if (event.getStartTime() < from) return false;
      // The same event can be on both calendars.
      const id = event.getId() + event.getStartTime().getTime();
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    })
    .map(readShoot)
    .sort(function (a, b) { return a.start - b.start; });
}

function hasShootWord(event) {
  const words = event.getTitle().toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return SETTINGS.titleWords.some(function (word) { return words.indexOf(word.toLowerCase()) >= 0; });
}

function readShoot(event) {
  const title = event.getTitle().trim();
  const start = event.getStartTime();
  const end = event.getEndTime();
  // "Shoot: Loft interiors" and "Loft interiors shoot" both read as "Loft interiors".
  const name = title
    .replace(/^(photo\s*|video\s*)?shoot\s*[:\-–—|]\s*/i, '')
    .replace(/\s+(photo\s*|video\s*)?shoot$/i, '') || title || 'Shoot';
  const words = title + '\n' + event.getDescription();
  const kinds = [
    ['photo', /\bphotos?\b|\bphotography\b|\bstills\b|\bphotoshoot\b/i],
    ['video', /\bvideos?\b|\bvideography\b|\bfilm\b|\breel\b/i],
    ['drone', /\bdrone\b|\baerials?\b/i],
  ].filter(function (kind) {
    return kind[1].test(words);
  }).map(function (kind) { return kind[0]; });
  const kind = [/\btwilight\b|\bdusk\b/i.test(words) ? 'twilight' : '', listText(kinds)].join(' ').trim();
  return {
    start: start,
    end: end,
    name: name,
    address: event.getLocation().trim(),
    length: lengthText((end - start) / MINUTE),
    detail: sentence(kind),
  };
}

// Drives

function addDrives(shoots, now) {
  shoots.forEach(function (shoot, i) {
    if (!shoot.address) {
      shoot.note = 'No address';
      return;
    }
    const before = shoots[i - 1];
    const direct = before && before.address && shoot.start - before.end <= SETTINGS.homeBetweenHours * HOUR;
    const minutes = driveMinutes(direct ? before.address : SETTINGS.home, shoot.address, shoot.start, now);
    if (minutes == null) {
      shoot.note = 'Drive not found';
      return;
    }
    shoot.driveMinutes = minutes;
    shoot.leave = new Date(shoot.start.getTime() - (minutes + SETTINGS.arriveEarlyMinutes) * MINUTE);
    shoot.tight = Boolean(before && shoot.leave < before.end);
  });
}

function driveMinutes(from, to, arrive, now) {
  if (from === to) return 0;
  const cache = CacheService.getScriptCache();
  const id = cacheId('drive', [from, to, arrive.getTime()]);
  const saved = cache.get(id);
  if (saved) return Number(saved);

  let leg = null;
  try {
    const finder = Maps.newDirectionFinder().setOrigin(from).setDestination(to).setMode(Maps.DirectionFinder.Mode.DRIVING);
    // Google only uses traffic for a departure in the future. An hour ahead is close enough for that.
    const depart = new Date(arrive.getTime() - HOUR);
    if (depart > now) finder.setDepart(depart);
    const route = finder.getDirections().routes[0];
    leg = route && route.legs[0];
  } catch (error) {
    console.warn('Drive lookup failed: ' + error);
  }
  if (!leg) return null;
  const minutes = Math.ceil((leg.duration_in_traffic || leg.duration).value / 60);
  // Look again often when it's nearly time to go.
  cache.put(id, String(minutes), Math.abs(arrive - now) < 3 * HOUR ? 15 * 60 : 6 * 60 * 60);
  return minutes;
}

/** Finds a place, or null if Google doesn't know the address. */
function locate(address) {
  const cache = CacheService.getScriptCache();
  const id = cacheId('place', [address]);
  const saved = cache.get(id);
  if (saved) return JSON.parse(saved);
  try {
    const result = Maps.newGeocoder().geocode(address).results[0];
    if (!result) return null;
    // Two decimals is about a kilometer: plenty for weather, and vague to outsiders.
    const place = {
      lat: Math.round(result.geometry.location.lat * 100) / 100,
      lng: Math.round(result.geometry.location.lng * 100) / 100,
    };
    cache.put(id, JSON.stringify(place), 6 * 60 * 60);
    return place;
  } catch (error) {
    console.warn('Address lookup failed: ' + error);
    return null;
  }
}

// Weather

const WEATHER = [
  // The last code in each group, its icon and its words.
  [0, 'clear', 'Clear'],
  [1, 'clear', 'Mostly clear'],
  [2, 'partly', 'Some cloud'],
  [3, 'cloud', 'Overcast'],
  [48, 'fog', 'Fog'],
  [57, 'rain', 'Drizzle'],
  [67, 'rain', 'Rain'],
  [77, 'snow', 'Snow'],
  [82, 'rain', 'Showers'],
  [86, 'snow', 'Snow showers'],
  [99, 'storm', 'Thunderstorm'],
];

/**
 * Returns hourly forecasts by place, or whatever it could get.
 *
 * Open-Meteo limits free requests by internet address, and Google's are shared with other
 * people's scripts. So this tries again when it's refused, then uses the last forecast it got.
 */
function getForecasts(places) {
  const wanted = {};
  places.filter(Boolean).forEach(function (place) { wanted[placeId(place)] = place; });
  const ids = Object.keys(wanted).sort();
  if (!ids.length) return {};

  const cache = CacheService.getScriptCache();
  const forecasts = {};
  const missing = ids.filter(function (id) {
    const saved = JSON.parse(cache.get(cacheId('weather', [id, SETTINGS.units])));
    if (saved) forecasts[id] = saved.hourly;
    return !saved || Date.now() - saved.at > 30 * MINUTE;
  });
  if (!missing.length) return forecasts;

  const metric = SETTINGS.units !== 'imperial';
  const query = {
    latitude: missing.map(function (id) { return wanted[id].lat; }).join(','),
    longitude: missing.map(function (id) { return wanted[id].lng; }).join(','),
    hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m,is_day',
    temperature_unit: metric ? 'celsius' : 'fahrenheit',
    wind_speed_unit: metric ? 'kmh' : 'mph',
    timeformat: 'unixtime',
    // Days are counted in UTC, so this always covers the whole local day.
    past_days: 1,
    forecast_days: 3,
  };
  if (SETTINGS.openMeteoKey) query.apikey = SETTINGS.openMeteoKey;
  const url = 'https://' + (SETTINGS.openMeteoKey ? 'customer-' : '') + 'api.open-meteo.com/v1/forecast?' +
    Object.keys(query).map(function (name) { return name + '=' + encodeURIComponent(query[name]); }).join('&');
  try {
    let response;
    for (let tries = 1; ; tries++) {
      response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const code = response.getResponseCode();
      if (code === 200) break;
      if (tries === 5 || (code !== 429 && code < 500)) throw new Error('HTTP ' + code);
      Utilities.sleep(1000);
    }
    // One place comes back alone, and several come back as a list in the same order.
    const answers = [].concat(JSON.parse(response.getContentText()));
    missing.forEach(function (id, i) {
      forecasts[id] = answers[i].hourly;
      cache.put(cacheId('weather', [id, SETTINGS.units]), JSON.stringify({ at: Date.now(), hourly: answers[i].hourly }), 6 * 60 * 60);
    });
  } catch (error) {
    console.warn('Weather lookup failed: ' + error);
  }
  return forecasts;
}

function forecastAt(forecasts, place, time) {
  const hourly = place && forecasts[placeId(place)];
  if (!hourly) return null;
  const hour = Math.round(time / HOUR) * 3600;
  const i = hourly.time.indexOf(hour);
  if (i < 0 || hourly.temperature_2m[i] == null) return null;
  const code = hourly.weather_code[i];
  const kind = WEATHER.find(function (row) { return code <= row[0]; }) || WEATHER[3];
  const night = !hourly.is_day[i];
  const rain = hourly.precipitation_probability[i];
  const freezing = hourly.temperature_2m[i] <= (SETTINGS.units === 'imperial' ? 32 : 0);
  return {
    icon: night && kind[1] === 'clear' ? 'moon' : night && kind[1] === 'partly' ? 'cloud' : kind[1],
    text: kind[2],
    // "+ 0" turns -0 into 0.
    temp: (Math.round(hourly.temperature_2m[i]) + 0) + '°',
    rain: rain == null ? '' : (code > 48 ? 'Chance ' : freezing ? 'Snow ' : 'Rain ') + rain + '%',
    wind: 'Wind ' + Math.round(hourly.wind_speed_10m[i]) + (SETTINGS.units === 'imperial' ? ' mph' : ' km/h'),
  };
}

// Light

/** The evening moment when the sun sinks to 6 degrees, or null if it never does. */
function eveningGoldenHour(from, to, place) {
  let before = null;
  let found = null;
  for (let t = from.getTime(); t < to.getTime(); t += MINUTE) {
    const height = sunHeight(t, place);
    if (before != null && before >= 6 && height < 6) found = new Date(t);
    before = height;
  }
  return found;
}

/** The sun's height above the horizon in degrees, good to a few hundredths. */
function sunHeight(t, place) {
  const rad = Math.PI / 180;
  const d = t / DAY + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * rad;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const declination = Math.asin(Math.sin(e) * Math.sin(l));
  const ascension = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const sidereal = (280.46061837 + 360.98564736629 * d + place.lng) * rad;
  const lat = place.lat * rad;
  return Math.asin(Math.sin(lat) * Math.sin(declination) +
    Math.cos(lat) * Math.cos(declination) * Math.cos(sidereal - ascension)) / rad;
}

// Words

function clock(time, zone) {
  return SETTINGS.clock === 12
    ? Utilities.formatDate(time, zone, 'h:mm a').toLowerCase()
    : Utilities.formatDate(time, zone, 'HH:mm');
}

function driveText(minutes) {
  return minutes < 60 ? minutes + ' min drive' : lengthText(minutes) + ' drive';
}

function lengthText(minutes) {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return rest + ' min';
  return hours + ' h' + (rest ? ' ' + (rest < 10 ? '0' : '') + rest : '');
}

function listText(words) {
  return words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
}

function sentence(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function seconds(time) {
  return Math.floor(time.getTime() / 1000);
}

/** Midnight in the calendar's own time zone, through clock changes. */
function startOfDay(time, zone) {
  const date = Utilities.formatDate(time, zone, 'yyyy-MM-dd');
  return Utilities.parseDate(date + ' 00:00', zone, 'yyyy-MM-dd HH:mm');
}

function placeId(place) {
  return place.lat + ',' + place.lng;
}

function cacheId(kind, parts) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(parts), Utilities.Charset.UTF_8);
  return kind + ':' + Utilities.base64EncodeWebSafe(digest);
}
