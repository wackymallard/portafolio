# Phone ↔ bridge protocol (version 2)

How a paired app or wall screen talks to the HomeRadar Bridge, at home or
through the relay. The code is in `packages/core/src/secure` (pairing,
handshake, encryption) and `packages/core/src/protocol` (messages); both
sides use the same code. The relay is `apps/relay`.

## Pairing link

The bridge's setup page shows this as a QR code (and as text to copy):

```
homeradar://pair?v=1&b=<bridgeId>&n=<bridge name>&h=<host>,<host>&p=<port>&d=<deviceId>&k=<key>
```

| Field | Meaning |
| --- | --- |
| `v` | Link format, `1` |
| `b` | Bridge id: 8–64 characters of `A-Z a-z 0-9 _ -`, random, made once per bridge |
| `n` | Bridge name, for display |
| `h` | Up to 4 addresses (IPv4 or host name) to try in order, comma-separated |
| `p` | Port, normally 8099 |
| `d` | This phone's id, random |
| `k` | This phone's key: 32 random bytes, base64url |
| `r` | Optional (milestone 6): the relay's address, `https://<host>` (or `http://` for `localhost` / `127.0.0.1` only, for testing), no path |
| `ri` | Optional (milestone 6), with `r`: the relay id, 16–64 characters of `A-Z a-z 0-9 _ -`, random, made once per bridge |
| `t` | Optional (milestone 6): `screen` for a wall screen's pairing. The phone app refuses these, and the bridge treats the device as read-only (section 7). |

The phone stores these as its credentials (Keychain on iOS; browser storage
for a wall screen). The bridge stores the same id and key in `bridge.json`. A
link that is never used expires after 15 minutes. An invalid `r` or `ri` is
dropped and the rest of the link still pairs.

A wall screen gets the link inside the dashboard's address, after `#pair=`
(URL-encoded): `http://<bridge>:8099/app/dashboard#pair=<link>` at home, or
`https://<relay>/app/dashboard#pair=<link>` anywhere. Browsers don't send
the part after `#` to the server, and the dashboard removes it from the
address bar after reading it.

## Connection

WebSocket to `ws://<host>:<port>/ws` at home, or `wss://<relay host>/phone/<relay id>`
through the relay (section 6). Every message is one JSON text frame, and
everything below is the same on both routes: the relay only passes frames
along.

### 1. Handshake (plain JSON; nothing secret in it)

```
bridge → phone  {"type":"challenge","protocol":2,"bridgeId":"…","nonce":"<32 random bytes, b64url>"}
phone  → bridge {"type":"auth","protocol":2,"deviceId":"…","nonce":"<32 random bytes>","proof":"…"}
bridge → phone  {"type":"auth_ok","proof":"…"}
             or {"type":"auth_failed","reason":"unknown_device|bad_proof|protocol|timeout","message":"…"}
```

- `proof` = HMAC-SHA256(key, `homeradar/v2/<role>|<bridgeId>|<deviceId>|<server nonce>|<client nonce>`),
  base64url, with role `client` from the phone and `server` from the bridge.
- The phone checks the bridge id before answering (a different bridge at the
  same address is skipped) and checks the bridge's proof after `auth_ok` (a
  bridge without the key is treated as unreachable, never as live).
- The phone has 10 seconds to answer the challenge.
- `unknown_device` or `bad_proof` means the phone was removed: the app stops
  and asks to pair again.

### 2. Session

Both sides derive a session key:

```
session key = HKDF-SHA256(ikm = key, salt = server nonce ‖ client nonce,
                          info = "homeradar/v2/session|<bridgeId>|<deviceId>", 32 bytes)
```

From then on every message is a sealed frame:

```
{"type":"sealed","n":"<24-byte random nonce, b64url>","c":"<ciphertext, b64url>"}
```

- Cipher: XChaCha20-Poly1305, associated data `homeradar/v2/s2c` (bridge to
  phone) or `homeradar/v2/c2s` (phone to bridge), so a frame can't be
  reflected back to its sender.
- Plaintext: `{"q": <sequence number>, "m": <message>}`. Each direction counts
  from 1 and every frame must have a higher number than the last, so frames
  can't be replayed or reordered.
- Any frame that fails to decrypt or is out of sequence closes the connection.

### 3. Messages (inside sealed frames)

Bridge → phone:

| Message | When |
| --- | --- |
| `{"type":"hello","bridgeId","bridgeName","version","protocol","features"?,"relay"?,"role"?}` | Right after the handshake, and again when remote access is turned on or off. `features` (milestone 5) lists what the bridge can do: `["history"]` when it keeps activity history. Missing means none. `relay` (milestone 6) is `{url, relayId}` while remote access is on, or `null` while it's off; the phone saves it with its pairing, so it can use the relay away from home. Missing (an older bridge) leaves the phone's saved relay alone. `role` (milestone 6) is `phone` or `screen`, what the bridge thinks this device is. `subscription` (milestone 8) is the bridge's plan, see section 9. |
| `{"type":"home","home":{people, areas, radars}}` | After hello, and whenever people, areas or radars change |
| `{"type":"live","live":{ts, ha, haMessage?, people, radars, tracks?}}` | On every change (at most 5 per second), at least every 5 seconds, and when a dot expires (a lost body, a name's grace period, an unknown dot to hide) |
| `{"type":"pong","ts"}` | Answer to a ping |
| `{"type":"error","code","message"}` | Reserved |

Phone → bridge: `{"type":"ping","ts"}` every 10 seconds, plus the plan
messages in section 4, the history messages in section 5 and the
subscription report in section 9. The phone reconnects if nothing arrives for 30
seconds.

The shapes of `home` and `live` are the `BridgeHome` and `BridgeLive` types
in `packages/core/src/home/types.ts`. In short: `people` are `{personId,
state, areaId, areaName, since}` with the raw Bermuda state, and `radars` are
`{id, targets: [{index, x, y}], available, updatedAt}` with x/y in mm as the
LD2450 reports them (targets at 0, 0 are left out).

`ha` is the bridge's link to Home Assistant: `connected`, `connecting`,
`not_configured` (no token), `auth_failed` (token rejected) or `error`.

`tracks` (milestone 4) are the dots: phones and radars fused on the bridge,
on the shared plan. One per person, plus one per unknown body (`personId`
null). Each is `{id, personId, floorId, roomId, position: {x, y}, source,
motion: {state, since}, held?}`, the `Track` type in
`packages/core/src/plan/presence.ts`:

- `id` is `person:<personId>` or `unknown:<n>`, stable from one update to the
  next while the bridge keeps tracking that body.
- `position` is in millimetres on the floor (origin top-left, y down).
- `source` is `phone+radar` (the person's body, seen by a radar in their
  phone's room), `radar` (an unknown body) or `phone` (only the phone's room
  is known: drawn at the room's centre).
- `motion.state` is `walking` or `still`, with `since` in epoch ms.
- `held: true` means the radar lost them (the LD2450 misses people who sit
  still) and the dot stays where it last saw them, while their phone stays
  in that room.

`tracks` is left out when there's no shared plan yet; the phone then places
people at the centre of their phone's room, as in milestone 2. A phone
ignores `tracks` if any entry is malformed (or there are more than 200), and
drops dots on floors it doesn't know (a person there is drawn from their
phone's room instead).

### 4. The shared floor plan (milestone 3)

The bridge keeps one floor plan for the house and sends it to every paired
phone. These messages travel inside sealed frames too.

Bridge → phone:

| Message | When |
| --- | --- |
| `{"type":"plan","plan":<SharedPlan or null>}` | After `home`, and to every phone whenever the plan changes. `null` until a phone saves one. |
| `{"type":"plan_result","requestId","ok":true,"revision","updatedAt","updatedBy"}` | The bridge saved a `plan_put` |
| `{"type":"plan_result","requestId","ok":false,"code":"conflict","message","plan"}` | The `plan_put` was based on an older revision; `plan` is the bridge's current one |
| `{"type":"plan_result","requestId","ok":false,"code":"missing_image","message","missing":[hash…]}` | The plan uses pictures the bridge doesn't have yet |
| `{"type":"plan_result","requestId","ok":false,"code":"invalid","message"}` | The plan breaks the limits below |
| `{"type":"image_stored","hash"}` / `{"type":"image_failed","hash","message"}` | A picture upload arrived whole and matched its hash, or didn't |
| `{"type":"image_data","hash","mime","index","total","data"}` | One piece of a picture a phone asked for |
| `{"type":"image_missing","hash"}` | The bridge doesn't have that picture |

Phone → bridge:

| Message | When |
| --- | --- |
| `{"type":"plan_put","requestId","baseRevision","floors":[SharedFloor…]}` | Saving the plan. `baseRevision` is the revision the phone's copy started from (0 for none). |
| `{"type":"image_put","hash","mime","bytes","index","total","data"}` | One piece of a picture, before the `plan_put` that uses it |
| `{"type":"image_get","hash"}` | Asking for a picture the phone doesn't have |

`SharedPlan` is `{revision, updatedAt, updatedBy, floors}`, defined in
`packages/core/src/sync/plan.ts`. `updatedBy` is the saving phone's label
from the setup page ("Phone 1"); the bridge fills it in, not the phone. A
`SharedFloor` is the app's floor (rooms, radars, size) with the picture's
file path replaced by `{hash, bytes, widthPx, heightPx, mmPerPx, calibrated}`.

Pictures:
- Named by the SHA-256 of the file, base64url (43 characters). The same
  picture is stored and sent once, whichever floor uses it.
- Sent in pieces of 64 KB, base64url in `data`, numbered `index` from 0 to
  `total − 1`. The receiver checks the whole file against its hash and its
  type (JPEG, PNG or WebP by its first bytes) before keeping it.
- The bridge stores them as `plans/<hash>.<jpg|png|webp>` and deletes the
  ones no floor uses any more.

Limits, checked on both sides: 6 floors, 40 rooms and 24 radars a floor, 48
corners a room, names up to 60 characters, pictures up to 15 MB and 4096 px
on a side.

How a phone decides what to do when it connects or the plan changes
(`PlanSync` in `packages/core/src/sync/planSync.ts`). The phone remembers
which bridge and revision its copy matches, and whether it has changes not
yet shared:

| Situation | What happens |
| --- | --- |
| The bridge has no plan | The phone shares its own, if it has one |
| Both have the same plan | Nothing: "Shared" |
| The phone has never shared with this bridge | Empty phone: it takes the bridge's plan. Otherwise it asks which to keep. |
| No changes on the phone | It takes the bridge's plan |
| Changes on the phone, bridge still at the revision they started from | It shares them |
| Changes on the phone, and the bridge moved on | It asks which to keep |

Keeping the bridge's plan replaces the phone's copy. Keeping the phone's sends
it with the bridge's current revision as `baseRevision`, so it replaces the
plan on the bridge and, through the `plan` broadcast, on every other phone.

### 5. Activity history (milestone 5)

The bridge records room visits and keeps them for `keepDays` days (from
milestone 8, as long as its plan says: section 9). A phone asks for them
when the Activity tab shows a day; it doesn't keep them.

Phone → bridge:

| Message | When |
| --- | --- |
| `{"type":"history_get","requestId","from","to"}` | Asking for the visits that overlap `[from, to)` (epoch ms). `to` must be after `from`, at most 8 days later. |
| `{"type":"history_clear"}` | Deleting all activity history, for everyone |

Bridge → phone:

| Message | When |
| --- | --- |
| `{"type":"history","requestId","ok":true,"keepDays","now","visits":[Visit…],"truncated","shownFrom"?}` | The answer. `now` is the bridge's clock, for visits still going on. `truncated` is true when there were more than 3000 visits (or 600 KB) and the earliest were left out. From milestone 8, `keepDays` is how many days phones may see (1 on Free or after a plan ended), and `shownFrom` the oldest moment they may see: the bridge cuts the request's `from` to it, and the Activity tab goes back to the day that holds it. |
| `{"type":"history","requestId","ok":false,"message"}` | The bridge can't answer (it keeps no history) |
| `{"type":"history_cleared","at"}` | To every phone after someone deleted the history, so screens showing it ask again |

A `Visit` is `{personId, floorId, roomId, areaId, name, start, end}`
(`packages/core/src/history/index.ts`): the room on the plan (`floorId`,
`roomId`), or else the Home Assistant area (`areaId`), its name at the
time, and when the visit started and ended (`end` null while it's still
going on). Only household members get visits, only stays of 30 seconds or
more are recorded, and positions are never stored.

How a visit is recorded: each update, the bridge takes the room of the
person's dot on the plan, or else their phone's area. A new room becomes a
visit once they've been there 30 s, dated from when they walked in; the
previous visit ends when they were last seen in it. Passing through another
room for under 30 s, or going unseen for under 2 minutes, doesn't end a
visit.

A phone asks only if `hello` listed `history`. Otherwise it says the bridge
needs updating. A request made between the handshake and `hello` waits for
`hello` (up to 10 s) before deciding. A request the bridge doesn't answer
within 10 s counts as failed.

### 6. Remote access through the relay (milestone 6)

The relay is a Cloudflare Worker with one Durable Object per relay id
(`apps/relay/src/worker.ts`, rules in `apps/relay/src/room.ts`). It runs on
the user's own Cloudflare account. It never sees a key: it forwards the
frames above without opening them.

The bridge connects out (no port forwarding):

```
wss://<relay host>/bridge/<relay id>      header x-homeradar-token: <token>
```

- The token is 32–128 characters of `A-Z a-z 0-9 _ -`, random, made by the
  bridge when remote access is first turned on, and kept in `bridge.json`.
- The first bridge to connect to a relay id claims it: the relay stores the
  SHA-256 of its token. Later connections must bring the same token. Missing:
  `401`. Different: `403`.
- A second connection from the bridge replaces the first (closed with 4000),
  and phones on the old one are closed with 4004 so they reconnect.
- The bridge sends the text `ping` every 25 s; the relay answers `pong`
  without waking the Durable Object. The bridge reconnects if it hears
  nothing for 70 s, with a growing delay (1 s, 2 s, 4 s … up to a minute)
  if connecting fails.

Phones and screens away from home connect to:

```
wss://<relay host>/phone/<relay id>
```

and then do exactly what they do at home (sections 1–5). Between relay and
bridge, each phone's frames are wrapped in a small envelope, so one bridge
connection carries every phone:

| Envelope | Meaning |
| --- | --- |
| relay → bridge `{"t":"open","c":"<id>"}` | A phone connected; `c` is 12 random hex characters, new for each connection |
| relay → bridge `{"t":"msg","c","d":"<frame>"}` | A frame from that phone, unchanged |
| relay → bridge `{"t":"close","c"}` | That phone went away |
| bridge → relay `{"t":"msg","c","d":"<frame>"}` | A frame for that phone, unchanged |
| bridge → relay `{"t":"close","c"}` | Close that phone's connection |

For the bridge, each relayed phone is an ordinary connection whose address
is "the relay". Turning remote access off closes them.

Close codes the relay sends to phones:

| Code | Meaning |
| --- | --- |
| 4004 | The bridge isn't connected to the relay (or just went away). The app says so and keeps trying. |
| 4008 | Too many phones on this relay id (16) |
| 1009 | A frame over 2,000,000 characters |

Choosing a route, in the app: it tries the bridge's home addresses first (3 s
each when a relay is known), then the relay (10 s), starting next time with
whichever worked last. While connected through the relay it checks the home
addresses every 60 s and moves back when the bridge answers there. On an
`https://` page (the dashboard loaded from the relay) only the relay is
tried, because a secure page can't open `ws://` connections.

The relay also serves the dashboard (the app's web build) at `/app/`, and
redirects `/` to `/app/dashboard`. Anything else is `404`.

### 7. Wall screens (milestone 6)

A screen is paired like a phone (`t=screen` in its link) and uses the same
handshake and messages, with these differences on the bridge:

- `plan_put` gets `{"type":"plan_result","requestId","ok":false,"code":"invalid","message":"A wall screen can't change the plan."}`.
- `image_put` and `history_clear` get `{"type":"error","code":"read_only","message":"A wall screen can only show HomeRadar."}`.
- `hello` says `"role":"screen"`.

The dashboard never sends those anyway: it always takes the bridge's plan
(and never offers its own), and asks for today's history every 30 seconds
while it shows it.

### 8. Pairing by approval (milestone 7)

A phone that found the bridge on the Wi-Fi (Bonjour TXT `pair=approve`) or
was given its address asks to pair on the same socket, with no key yet. It
is Bluetooth-style numeric comparison: each side commits to a random nonce
before seeing the other's, so a device in the middle can't choose keys that
make the two six-digit codes match (one try in a million per request). All
messages are plain JSON; the pairing itself travels sealed.

1. Bridge → phone: the usual `challenge` (the phone checks `protocol` and
   otherwise ignores it).
2. Phone → bridge: `{"type":"pair_hello","protocol":2,"pub":A,"label":"iPhone"}`.
   `A` is a fresh X25519 public key (base64url, 32 bytes). `label` is
   generic (iPhone, iPad, Android phone, Browser), never the device's own
   name; the bridge keeps letters, digits and simple punctuation, 40 at most.
3. Bridge → phone: `{"type":"pair_commit","pub":B,"commit":C}` with
   `C = SHA-256("homeradar/pair/commit|" ‖ B ‖ A ‖ Nb)` and a fresh 32-byte
   nonce `Nb` it keeps to itself for now.
4. Phone → bridge: `{"type":"pair_nonce","nonce":Na}`.
5. Bridge → phone: `{"type":"pair_reveal","nonce":Nb}`. The phone checks
   `C`; if it doesn't match, it stops (`tampered`).
6. Both show the code: the first 4 bytes of
   `SHA-256("homeradar/pair/code|" ‖ A ‖ B ‖ Na ‖ Nb)` as a big-endian
   number, mod 10⁶, as six digits ("123 456"). The bridge lists the request
   on the setup page with the code, the label and the phone's address.
7. **Approve** on the setup page: the bridge makes a phone (as **Pair a
   phone** does), seals its pairing details (the same fields as the link,
   with the address the phone used first) and sends
   `{"type":"pair_approved","n":…,"c":…}`: XChaCha20-Poly1305 under
   `HKDF-SHA256(X25519(a, B), salt Na ‖ Nb, info "homeradar/pair/seal|" ‖ A ‖ B)`
   with AAD `homeradar/pair/approved`. The phone saves it and reconnects
   with the normal handshake. The bridge closes the socket after 5 s.
8. Otherwise the bridge sends `{"type":"pair_denied","reason":…}` and
   closes: `denied` (Decline), `expired` (no answer in 3 minutes), `busy`
   (3 requests already waiting), `not_here` (asked through the relay: pairing
   only works at home), `protocol` (messages out of order or malformed).

Closing the socket takes the request off the setup page. A request through
the relay is always refused, so someone with the relay's address can't put
requests on your setup page.

### 9. Plans (milestone 8)

The household's plan belongs to the bridge. The bridge makes a random
32-byte `accountSecret` (base64url, in `bridge.json`; bridges with remote
access from milestones 6–7 reuse their relay token), and its account ID is

```
"hr_" + base64url(SHA-256("homeradar/account|" + accountSecret))[0..22]
```

which RevenueCat files purchases under (the App User ID). From milestone 8
the relay token *is* the account secret, so the relay can work out the same
ID and a bridge can't claim another's.

Bridge → phone, in `hello` and on its own whenever it changes:

```
{"type":"subscription","subscription":{
  "accountId":"hr_…", "status":"free|active|ended", "tier":"free|plus|pro",
  "plan":"plus|pro"|null, "expiresAt":ms|null, "renews":bool,
  "keepDays":n, "shownDays":n, "deleteAt":ms|null}}
```

`tier` is what applies now (free once a plan has ended); `plan` is the paid
plan, active or recently ended. `keepDays` is what the bridge keeps,
`shownDays` what phones see (1 unless a plan is active). `deleteAt` is when
an ended plan's older history goes: `expiresAt` + 7 days, or + 30 days if it
was due to renew and nobody has confirmed it. The rules are
`subscriptionState` in `packages/core/src/subscription/index.ts`.

Phone → bridge, after a purchase, a restore or a look-up:

```
{"type":"subscription_report","accountId":"hr_…","tier":"free|plus|pro","expiresAt":ms|null,"renews":bool}
```

The bridge ignores it from wall screens and for another account ID. A report
of `free` while the bridge has a plan counts as the plan ending now (so the
7 days still apply).

**The shared relay** (a relay with `REVENUECAT_SECRET_KEY`) checks before it
lets a bridge in:

- It works out the account ID from the token, and asks RevenueCat
  `GET /v1/subscribers/{accountId}` (entitlements `plus` and `pro`; Pro wins,
  an entitlement past its date counts for one more day). It keeps the answer
  in the relay id's storage: an active plan is asked about again after 6
  hours or when its period ends, a missing one after 60 s. If RevenueCat
  can't be reached, an answer up to 3 days old still counts.
- No active plan: `402` (with a message). Couldn't check at all: `503`. The
  bridge shows **waiting for a plan**, tries again every hour, and at once
  when a phone reports a plan.
- Let in: the relay sends the bridge `{"t":"plan","d":{"tier","expiresAt","renews"}}`
  (an envelope like those in section 6, outside any phone's frames), and
  again after each re-check. The bridge takes it like a phone's report.
- If a re-check finds the plan over, it closes the phones with **4402** and
  then the bridge with **4402**. Phones that connect while the bridge is
  away because of its plan also get 4402, and the app says remote access
  needs Plus or Pro.

A relay without the key admits every bridge with the right token, as in
milestone 6, and never sends `plan`.

## Versioning

`protocol` in the challenge must equal the app's. If not, the app shows
"Update needed" and stops. Version 1 was milestone 1's unauthenticated demo
stream and is no longer accepted. Milestone 3 added the plan messages without
changing the version: a milestone 2 phone ignores them, and a milestone 3
bridge never needs an answer to them. Milestone 4 added `tracks` to `live`
the same way: older phones ignore the field, and newer phones work without
it (an older bridge, or no shared plan). Milestone 5 added the history
messages and `features` in `hello`, again without a new version: an older
bridge ignores `history_get`, and a phone only sends it when `features`
says the bridge can answer. Milestone 6 added `relay` and `role` to `hello`
and the optional `r`, `ri` and `t` link fields, again without a new version:
older phones ignore them, an older bridge's `hello` has no `relay` (so a
phone keeps whatever it had saved), and older phones' links simply have no
relay. Milestone 7 added the pairing messages, again without a new version:
an older bridge hangs up on `pair_hello` after its challenge (the app then
says to update it or use the QR code) and doesn't advertise `pair=approve`,
so the app offers the QR code instead. Milestone 8 added `subscription` (in
`hello` and as a message), `subscription_report`, `shownFrom`, the relay's
`plan` envelope and close code 4402, again without a new version: older
phones ignore them, a phone without `subscription` from the bridge says it
needs updating for plans, and an older bridge ignores the report.
