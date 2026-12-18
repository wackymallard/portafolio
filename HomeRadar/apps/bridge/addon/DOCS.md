# HomeRadar Bridge

Runs next to Home Assistant and serves the HomeRadar app on your home network.
It reads your Bermuda phone sensors and LD2450 radar sensors, combines each
phone's room with the radar readings on your shared floor plan, and paired
phones get a live view of where everyone is. Anyone the radars see without a
phone (a visitor, a pet) shows as an unnamed "Person or pet" dot. It also
keeps a history of which rooms each person was in, for the app's Activity tab.

## Setup

1. Start the add-on and open **HomeRadar** in the sidebar.
2. Under **Phone sensors found**, give each person's Bermuda area sensor a name
   and tap **Add person**.
3. Tap **Pair a phone** and scan the QR code with the HomeRadar app. Make one
   code per phone; each code works for 15 minutes.

The add-on uses Home Assistant's own access (the Supervisor token), so you
don't create a long-lived access token.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `name` | `HomeRadar Bridge` | The name shown in the app. |
| `public_host` | (detected) | Address to put in pairing codes if the detected one is wrong, e.g. `192.168.1.10`. |
| `history_days` | `30` | How many days of activity history to keep (1–365). Older days are deleted every hour. |

Phones connect to port **8099** on your Home Assistant machine.

## Security

- The setup page only opens through Home Assistant's sidebar, never from the
  network directly.
- Each phone gets its own key in its QR code. The key is never sent over the
  network: the phone proves it has it, and everything after that is encrypted
  (XChaCha20-Poly1305). Remove a phone on the setup page to cut it off at once.
- Paired phone keys, the shared floor plan (with its pictures) and the
  activity history are kept in the add-on's private `/data` folder.

## Privacy

The bridge talks only to Home Assistant and to apps on your local network. It
makes no other network calls. Live positions are worked out in memory and
not written to disk.

The activity history records room visits of the people you added (not
visitors or pets): the room, and when they went in and out. Stays under 30
seconds aren't recorded, and positions within a room never are. It is kept
in `/data/history`, one file per day, for `history_days` days. Delete all of
it under **Activity history** on the setup page (or from the app's Activity
tab); removing a person deletes theirs.
