// Runs the Apps Script feed against stand-ins for Google's services.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const at = (text) => new Date(text);

function part(time, zone, options) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', ...options })
    .formatToParts(time).map((p) => [p.type, p.value]));
}

const formats = {
  'HH:mm': (t, z) => { const p = part(t, z, { hour: '2-digit', minute: '2-digit' }); return `${p.hour}:${p.minute}`; },
  'h:mm a': (t, z) => {
    const p = part(t, z, { hour: '2-digit', minute: '2-digit' });
    return `${p.hour % 12 || 12}:${p.minute} ${p.hour < 12 ? 'AM' : 'PM'}`;
  },
  'EEE d MMM': (t, z) => {
    const p = part(t, z, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${p.weekday} ${p.day} ${p.month}`;
  },
  'yyyy-MM-dd': (t, z) => {
    const p = part(t, z, { year: 'numeric', month: '2-digit', day: '2-digit' });
    return `${p.year}-${p.month}-${p.day}`;
  },
};

function event(title, start, end, extra = {}) {
  return {
    getId: () => extra.id ?? title,
    getTitle: () => title,
    getStartTime: () => at(start),
    getEndTime: () => at(end),
    getLocation: () => extra.location ?? '',
    getDescription: () => extra.description ?? '',
    getMyStatus: () => extra.status ?? 'OWNER',
    isAllDayEvent: () => extra.allDay ?? false,
  };
}

/** Loads the script with the given calendars. Drives take `drive(from, to)` seconds. */
function load({ main = [], shoots, zone = 'America/Edmonton', drive = () => 1500, weather, settings = {}, fail = {} } = {}) {
  const log = { drives: [], fetches: [], lines: [] };
  const cache = new Map();
  const properties = new Map();
  const calendar = (id, events) => ({
    getId: () => id,
    getTimeZone: () => zone,
    getEvents: (from, to) => events.filter((e) => e.getEndTime() > from && e.getStartTime() < to),
  });
  const context = vm.createContext({
    console: { log: (x) => log.lines.push(x), warn: (x) => log.lines.push(x), error: (x) => log.lines.push(x) },
    CalendarApp: {
      GuestStatus: { NO: 'NO' },
      getDefaultCalendar: () => calendar('main', main),
      getCalendarsByName: () => (shoots ? [calendar('shoots', shoots)] : []),
    },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => properties.get(k) ?? null,
        setProperty: (k, v) => properties.set(k, v),
        deleteProperty: (k) => properties.delete(k),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ setMimeType: () => ({ text }) }),
    },
    Maps: {
      DirectionFinder: { Mode: { DRIVING: 'driving' } },
      newDirectionFinder: () => {
        const q = {};
        const finder = {
          setOrigin: (v) => { q.from = v; return finder; },
          setDestination: (v) => { q.to = v; return finder; },
          setMode: () => finder,
          setDepart: (v) => { q.depart = v; return finder; },
          getDirections: () => {
            if (fail.maps) throw new Error('quota');
            log.drives.push(q);
            const value = drive(q.from, q.to);
            return { routes: value == null ? [] : [{ legs: [{ duration: { value } }] }] };
          },
        };
        return finder;
      },
      newGeocoder: () => ({
        geocode: (address) => ({
          results: address === 'nowhere' ? [] : [{ geometry: { location: { lat: 51.0447, lng: -114.0719 + address.length / 50 } } }],
        }),
      }),
    },
    UrlFetchApp: {
      fetch: (url) => {
        log.fetches.push(url);
        if (fail.weather) {
          fail.weather--;
          return { getResponseCode: () => 429, getContentText: () => '' };
        }
        const lats = new URL(url).searchParams.get('latitude').split(',');
        const answers = lats.map(() => ({ hourly: weather() }));
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(answers.length > 1 ? answers : answers[0]) };
      },
    },
    Utilities: {
      sleep: () => {},
      Charset: { UTF_8: 'utf8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, text) => createHash('sha256').update(text).digest(),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'),
      getUuid: () => crypto.randomUUID(),
      formatDate: (t, z, f) => formats[f](t, z),
      parseDate: (text, z) => {
        const guess = at(text.replace(' ', 'T') + ':00Z');
        for (let m = -14 * 60; m <= 14 * 60; m += 15) {
          const t = new Date(guess.getTime() + m * 60000);
          if (`${formats['yyyy-MM-dd'](t, z)} ${formats['HH:mm'](t, z)}` === text) return t;
        }
        throw new Error(`no ${text} in ${z}`);
      },
    },
  });
  vm.runInContext(`${code}\nObject.assign(SETTINGS, ${JSON.stringify({ home: 'Studio', ...settings })});`, context);
  return { log, context, page: (now) => JSON.parse(JSON.stringify(context.buildPage(at(now)))) };
}

/** Five days of hours around the test day, with one figure changing through the day. */
function hours(change = {}) {
  const time = Array.from({ length: 24 * 5 }, (_, i) => Date.UTC(2026, 4, 12) / 1000 + i * 3600);
  const local = time.map((t) => (new Date(t * 1000).getUTCHours() + 18) % 24);
  return {
    time,
    temperature_2m: local.map((h) => 8 + 10 * Math.sin(((h - 6) / 24) * Math.PI)),
    precipitation_probability: time.map(() => 10),
    weather_code: local.map((h) => (h < 11 ? 2 : h < 17 ? 1 : 0)),
    wind_speed_10m: time.map(() => 9.4),
    is_day: local.map((h) => (h >= 6 && h < 21 ? 1 : 0)),
    ...change,
  };
}

const day = [
  event('Shoot: Lake cabin', '2026-05-14T19:15-06:00', '2026-05-14T21:15-06:00', { location: 'C', description: 'Twilight video' }),
  event('Shoot: Loft interiors', '2026-05-14T09:00-06:00', '2026-05-14T10:30-06:00', { location: 'A', description: 'Photos only' }),
  event('Garden house shoot', '2026-05-14T11:15-06:00', '2026-05-14T13:15-06:00', { location: 'B', description: 'photo + drone' }),
  event('Lunch', '2026-05-14T13:30-06:00', '2026-05-14T14:00-06:00', { location: 'Cafe' }),
  event('The Hybrid Shooter: adding video to photo', '2026-05-14T18:00-06:00', '2026-05-14T19:00-06:00', { location: 'Hotel' }),
];
const drives = (from, to) => ({ StudioA: 25 * 60, AB: 40 * 60 - 20, StudioC: 35 * 60 })[from + to] ?? null;

test('a full day', () => {
  const { page, log } = load({ main: day, drive: drives, weather: hours });
  const result = page('2026-05-14T07:30-06:00');
  assert.equal(result.title, 'Thu 14 May');
  assert.deepEqual(result.shoots.map((s) => [s.leave, s.drive, s.time, s.name, s.length, s.detail]), [
    ['08:35', '25 min drive', '09:00', 'Loft interiors', '1 h 30', 'Photo'],
    ['10:35', '40 min drive', '11:15', 'Garden house', '2 h', 'Photo and drone'],
    ['18:40', '35 min drive', '19:15', 'Lake cabin', '2 h', 'Twilight video'],
  ]);
  assert.equal(result.until, at('2026-05-15T00:00-06:00') / 1000);
  assert.equal(result.weather.at, 'At 09:00');
  assert.equal(result.weather.text, 'Some cloud');
  assert.equal(result.weather.wind, 'Wind 9 km/h');
  assert.equal(result.shoots[2].weather.text, 'Clear');
  assert.equal(log.fetches.length, 1, 'all places share one weather request');
  page('2026-05-14T07:40-06:00');
  assert.equal(log.drives.length, 3, 'drives are remembered');
  assert.equal(log.fetches.length, 1, 'weather is remembered');
  assert.ok(!JSON.stringify(result).includes('Studio'), 'the home address stays in the script');
});

test('a shoots calendar takes every event on it, and none twice', () => {
  const both = event('Shoot: Loft', '2026-05-14T09:00-06:00', '2026-05-14T10:00-06:00', { id: 'x' });
  const { page } = load({
    main: [both],
    shoots: [both, event('12 Elm St', '2026-05-14T12:00-06:00', '2026-05-14T12:45-06:00', { location: 'A' })],
    weather: hours,
  });
  assert.deepEqual(page('2026-05-14T07:00-06:00').shoots.map((s) => [s.name, s.length, s.note]), [
    ['Loft', '1 h', 'No address'],
    ['12 Elm St', '45 min', ''],
  ]);
});

test('declined, all-day and overnight events stay out', () => {
  const { page } = load({
    main: [
      event('Shoot declined', '2026-05-14T09:00-06:00', '2026-05-14T10:00-06:00', { status: 'NO' }),
      event('Shoot day', '2026-05-14T00:00-06:00', '2026-05-15T00:00-06:00', { allDay: true }),
      event('Shoot stars', '2026-05-13T23:00-06:00', '2026-05-14T02:00-06:00'),
    ],
    weather: hours,
  });
  assert.deepEqual(page('2026-05-14T07:00-06:00').shoots, []);
});

test('a drive that starts before the last shoot ends is tight', () => {
  const { page } = load({
    main: [
      event('Shoot A', '2026-05-14T09:00-06:00', '2026-05-14T10:30-06:00', { location: 'A' }),
      event('Shoot B', '2026-05-14T10:45-06:00', '2026-05-14T11:30-06:00', { location: 'B' }),
    ],
    weather: hours,
  });
  assert.deepEqual(page('2026-05-14T07:00-06:00').shoots.map((s) => s.tight), [false, true]);
});

test('an empty day names the next shoot', () => {
  const { page } = load({
    main: [event('Shoot: Barn', '2026-05-16T08:30-06:00', '2026-05-16T10:00-06:00', { location: 'A' })],
    weather: hours,
  });
  const result = page('2026-05-14T07:00-06:00');
  assert.deepEqual(result.upcoming, { when: 'Sat 16 May, 08:30', name: 'Barn' });
  assert.equal(result.weather.at, 'Now');
});

test('it still answers when Maps and the weather are down', () => {
  const { page } = load({ main: day, weather: hours, fail: { maps: true, weather: 99 } });
  const result = page('2026-05-14T07:30-06:00');
  assert.deepEqual(result.shoots.map((s) => [s.leave, s.note]), Array(3).fill(['', 'Drive not found']));
  assert.equal(result.weather, null);
});

test('when the weather service refuses, it tries again, then uses the last forecast', () => {
  const fail = { weather: 3 };
  const { page, log, context } = load({ main: day, weather: hours, fail });
  const now = '2026-05-14T07:30-06:00';
  const first = page(now).weather;
  assert.equal(first.text, 'Some cloud');
  assert.equal(log.fetches.length, 4);

  page(now);
  assert.equal(log.fetches.length, 4, 'a fresh forecast is not fetched again');

  vm.runInContext('Date.now = () => new Date().getTime() + 60 * 60 * 1000', context);
  fail.weather = 99;
  assert.deepEqual(page(now).weather, first);
  assert.equal(log.fetches.length, 9);
});

test('an unknown address falls back to the weather at home', () => {
  const { page } = load({
    main: [event('Shoot', '2026-05-14T09:00-06:00', '2026-05-14T10:00-06:00', { location: 'nowhere' })],
    drive: () => null, weather: hours,
  });
  const [shoot] = page('2026-05-14T07:30-06:00').shoots;
  assert.equal(shoot.note, 'Drive not found');
  assert.equal(shoot.weather.text, 'Some cloud');
});

test('12-hour clock and imperial units', () => {
  const { page, log } = load({ main: day, drive: drives, weather: hours, settings: { clock: 12, units: 'imperial' } });
  const result = page('2026-05-14T07:30-06:00');
  assert.equal(result.shoots[2].time, '7:15 pm');
  assert.equal(result.weather.wind, 'Wind 9 mph');
  assert.match(log.fetches[0], /temperature_unit=fahrenheit/);
});

test('only the right key gets an answer', () => {
  const { context, log } = load({ main: day, drive: drives, weather: hours });
  const ask = (key) => JSON.parse(context.doGet({ parameter: { key } }).text);
  assert.deepEqual(ask(undefined), { v: 1, error: 'key' }, 'no key is set up yet');
  context.setUp();
  const key = log.lines.find((line) => line.startsWith('FEED_KEY: ')).slice(10);
  assert.equal(key.length, 64);
  assert.deepEqual(ask('wrong'), { v: 1, error: 'key' });
  assert.equal(ask(key).v, 1);
  assert.equal(ask(key).error, undefined);
});

test('golden hour matches an almanac', () => {
  const { context } = load({ weather: hours });
  const calgary = { lat: 51.05, lng: -114.07 };
  // From the astral library: the minute the sun's true height falls through 6 degrees.
  for (const [date, offset, expected] of JSON.parse(readFileSync(new URL('golden.json', import.meta.url)))) {
    const from = at(`${date}T00:00${offset}`);
    const found = context.eveningGoldenHour(from, new Date(from.getTime() + 864e5), calgary);
    assert.ok(Math.abs(found - at(expected)) <= 2 * 60000, `${date}: ${found?.toISOString()} is not ${expected}`);
  }
  assert.equal(context.eveningGoldenHour(at('2026-12-21T00:00Z'), at('2026-12-22T00:00Z'), { lat: 69.6, lng: 18.9 }), null);
});

// The pictures in the README come from these pages.
test('sample pages for the screen', () => {
  const folder = new URL('../build/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  const save = (name, page) => writeFileSync(new URL(name + '.json', folder), JSON.stringify(page));
  save('day', load({ main: day, drive: drives, weather: hours }).page('2026-05-14T07:30-06:00'));
  save('empty', load({ main: [event('Shoot: Barn', '2026-05-16T08:30-06:00', '2026-05-16T10:00-06:00', { location: 'A' })],
    weather: () => hours({ weather_code: Array(120).fill(71), temperature_2m: Array(120).fill(-24.4) }) }).page('2026-05-14T07:00-06:00'));
  const busy = ['Shoot: 1847 Whispering Pines Boulevard Southwest', 'Shoot: Peñalver & Muñoz résidence', 'Shoot: “Skyline” – penthouse 🏙️', 'Shoot: Bakery', 'Shoot: Rink']
    .map((title, i) => event(title, `2026-05-14T${String(8 + i * 2).padStart(2, '0')}:00-06:00`, `2026-05-14T${String(9 + i * 2).padStart(2, '0')}:45-06:00`,
      { location: i === 3 ? '' : 'ABCDE'[i], description: 'photo video drone twilight' }));
  save('busy', load({ main: busy, weather: () => hours({ weather_code: Array(120).fill(95) }), settings: { clock: 12 } }).page('2026-05-14T11:55-06:00'));
});
