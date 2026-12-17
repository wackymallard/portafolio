# Phone ↔ bridge protocol (version 2)

How a paired app talks to the HomeRadar Bridge. The code is in
`packages/core/src/secure` (pairing, handshake, encryption) and
`packages/core/src/protocol` (messages); both sides use the same code.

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

The phone stores these as its credentials (Keychain on iOS). The bridge
stores the same id and key in `bridge.json`. A link that is never used
expires after 15 minutes.

## Connection

WebSocket to `ws://<host>:<port>/ws`. Every message is one JSON text frame.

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
| `{"type":"hello","bridgeId","bridgeName","version","protocol"}` | Right after the handshake |
| `{"type":"home","home":{people, areas, radars}}` | After hello, and whenever people, areas or radars change |
| `{"type":"live","live":{ts, ha, haMessage?, people, radars}}` | On every change (at most 5 per second), and at least every 5 seconds |
| `{"type":"pong","ts"}` | Answer to a ping |
| `{"type":"error","code","message"}` | Reserved |

Phone → bridge: only `{"type":"ping","ts"}`, every 10 seconds. The phone
reconnects if nothing arrives for 30 seconds.

The shapes of `home` and `live` are the `BridgeHome` and `BridgeLive` types
in `packages/core/src/home/types.ts`. In short: `people` are `{personId,
state, areaId, areaName, since}` with the raw Bermuda state, and `radars` are
`{id, targets: [{index, x, y}], available, updatedAt}` with x/y in mm as the
LD2450 reports them (targets at 0, 0 are left out).

`ha` is the bridge's link to Home Assistant: `connected`, `connecting`,
`not_configured` (no token), `auth_failed` (token rejected) or `error`.

## Versioning

`protocol` in the challenge must equal the app's. If not, the app shows
"Update needed" and stops. Version 1 was milestone 1's unauthenticated demo
stream and is no longer accepted.
