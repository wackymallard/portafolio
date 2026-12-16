# HomeRadar Bridge

Runs next to Home Assistant and serves the HomeRadar app on your home network.

**Version 0.1.0 is a preview.** It only streams the fictional sample house
(demo mode), with no pairing. Live data from Bermuda and your LD2450 radars,
QR pairing and mDNS discovery arrive in the next version.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `mode` | `demo` | `demo` streams the sample house. `homeassistant` is not available yet. |
| `port` | `8099` | Port for the app's WebSocket connection and the status page. |

## Privacy

The bridge talks only to Home Assistant and to apps on your local network. It
makes no other network calls.
