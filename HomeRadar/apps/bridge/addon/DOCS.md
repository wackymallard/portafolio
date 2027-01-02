# HomeRadar Bridge

Runs next to Home Assistant and serves the HomeRadar app on your home network.
It reads your Bermuda phone sensors and LD2450 radar sensors, combines each
phone's room with the radar readings on your shared floor plan, and paired
phones get a live view of where everyone is. Anyone the radars see without a
phone (a visitor, a pet) shows as an unnamed "Person or pet" dot. It also
keeps a history of which rooms each person was in, for the app's Activity tab,
serves a wall-screen dashboard for tablets and computers, and can reach you
away from home through a relay you run on your own Cloudflare account.

## Install

1. In Home Assistant, go to **Settings → Apps → Install app**, open the
   **⋮** menu (top right), choose **Repositories** and add
   `https://github.com/wackymallard/portafolio#homeradar-release`.
2. Find **HomeRadar Bridge** in the list of apps, tap **Install**, then
   **Start**, and turn on **Show in sidebar**.

Updates show up in **Settings → Apps** like any other app's.

## Setup

1. Start the app and open **HomeRadar** in the sidebar.
2. Under **Phone sensors found**, give each person's Bermuda area sensor a name
   and tap **Add person**.
3. In the HomeRadar app, tap **Pair with bridge** and pick your bridge from
   the list (or type the address shown under **Paired phones**). A request
   appears on this page with a six-digit code: tap **Approve** if the phone
   shows the same code. **Pair with a QR code** still works too: one code per
   phone, each valid for 15 minutes.

The app uses Home Assistant's own access (the Supervisor token), so you
don't create a long-lived access token.

### Wall screens

Under **Wall screens**, tap **Pair a screen** and open the address on the
tablet or computer (scan the QR code with its camera, or type the address).
**At home** is `http://<your Home Assistant machine>:8099/app/dashboard#pair=…`;
**Anywhere** appears once remote access is on. A screen shows every floor,
who's home and today's activity, and can't change anything. Remove it there
if a tablet goes missing.

The dashboard is included when the app is built with `pnpm addon` (it
builds the dashboard first). Built with `pnpm --filter @homeradar/bridge build`
alone, the app works without it.

### Remote access (optional, off by default)

Remote access comes with the Plus and Pro plans, through the shared
HomeRadar relay. You can also run your own relay on a free Cloudflare
account (see the HomeRadar README: `pnpm relay:deploy`), which needs no plan.

1. In the setup page under **Remote access**, the shared relay's address is
   filled in (if the app has a `relay_url`); otherwise paste your own
   relay's address, like `https://homeradar-relay.<your-name>.workers.dev`.
2. Tap **Turn on**. It should say **On: connected to …**. On the shared
   relay without a plan it says **On, but waiting for a plan**, and connects
   as soon as a phone buys or restores Plus or Pro.
3. Open HomeRadar on each phone once at home, so it learns the relay. Away
   from home it then shows **Live · remote**.

The app connects out to the relay, so there's nothing to open on your
router. **Turn off** disconnects it at once.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `name` | `HomeRadar Bridge` | The name shown in the app. |
| `public_host` | (detected) | Address to put in pairing codes if the detected one is wrong, e.g. `192.168.1.10`. |
| `history_days` | (empty) | A limit on how many days of activity history to keep (1–365), whatever the plan. Empty: the plan decides (24 hours on Free, 30 days on Plus, 90 on Pro). If you set it before version 0.8.0, clear it so Pro can keep 90 days. |
| `relay_url` | (empty) | The relay offered on the setup page when turning on remote access (an `https://` address). |

Phones connect to port **8099** on your Home Assistant machine.

## Plans

The **Plan** card on the setup page shows Free, Plus or Pro, when it renews
or ends, and the bridge's account ID: a random ID (no name or email) that
purchases are filed under. Plans are bought in the HomeRadar app (**Plans** on
its start screen); whoever buys, everyone paired with this bridge gets it.
When a plan ends, phones see the last 24 hours, and older history is kept 7
more days before it's deleted.

## Security

- The setup page only opens through Home Assistant's sidebar, never from the
  network directly.
- Each phone gets its own key in its QR code. The key is never sent over the
  network: the phone proves it has it, and everything after that is encrypted
  (XChaCha20-Poly1305). Remove a phone on the setup page to cut it off at once.
- Paired phone and screen keys, the shared floor plan (with its pictures), the
  activity history and the remote access token are kept in the app's
  private `/data` folder.
- Through the relay, messages stay encrypted between the phone and the
  app: the relay passes them on without being able to read them.

## Privacy

The bridge talks only to Home Assistant and to apps on your local network.
With remote access turned on, it also keeps one connection to the relay on
Cloudflare (the shared one, or your own), carrying only encrypted messages
for phones and screens away from home. The shared relay also checks the
bridge's plan with RevenueCat, using the account ID it works out from the
bridge's token. The bridge itself makes no other network calls. Live positions are worked out in memory and
not written to disk.

The activity history records room visits of the people you added (not
visitors or pets): the room, and when they went in and out. Stays under 30
seconds aren't recorded, and positions within a room never are. It is kept
in `/data/history`, one file per day, for as long as the plan says (or
`history_days`, if shorter). Delete all of
it under **Activity history** on the setup page (or from the app's Activity
tab); removing a person deletes theirs.
