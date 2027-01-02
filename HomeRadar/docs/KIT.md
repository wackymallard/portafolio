# The kit: HomeRadar without Home Assistant

The goal: a box someone buys, plugs in and sets up from the app. A Raspberry
Pi and room boxes, with no Home Assistant, no ESPHome files and no Terminal.
Selling it is "someday"; this page is the path and where it stands.

The Home Assistant version stays, and comes first for testing on real
hardware. Both use the same bridge, app, floor plans and room boxes.

## Steps

| # | Step | State |
| --- | --- | --- |
| 1 | The Pi reads the room boxes itself | **Built**, see below. Not tried on real hardware |
| 2 | The Pi works out who is who from their phones (Bermuda's job today) | **Built**, see below. Not tried with a real phone; adding one still needs a key from a Mac |
| 3 | Setup from the app: the setup page opens only on the bridge's own computer, which a Pi with no screen doesn't have. Getting a phone's key without a Mac belongs here too | Next |
| 4 | Room boxes that arrive programmed: join Wi-Fi from the phone, each with its own key on a sticker, updates from the Pi | |
| 5 | A ready-made memory card for the Pi that starts HomeRadar by itself and updates safely | |
| 6 | A few kits in other people's homes | |
| 7 | Clearances to sell, final parts, packaging, support | Ask about these before buying parts in bulk |

## Step 1: what works now

Set `BRIDGE_STANDALONE=true` in `.env` and start the bridge. The setup page
then has a **Room boxes** card in place of Home Assistant:

- It lists boxes it finds on the network; you can also type an address.
- You give each one its room and its key (the `key:` line of its ESPHome
  file). The bridge connects to check both before saving, and says what's
  wrong if it can't.
- Positions, box health and the map work as they do with Home Assistant. A
  box that loses power shows as offline and comes back by itself.
- Names match Home Assistant's, so a plan drawn with one works with the other.
- A box sends its radar readings to both at once, so the radar side can be
  tried beside a working Home Assistant without changing the boxes. Its
  Bluetooth goes to one listener only: see step 2.

**Not yet:** the app's own help texts still mention Home Assistant.

The bridge uses [`esphome-client`](https://github.com/hjdhjd/esphome-client)
(ISC licence, no dependencies of its own). Keys are kept in `bridge.json`,
readable by its owner only, and are never shown or logged.

**To try it without hardware:** `esphome/tests/pretend-box.yaml` is a pretend
box made of real ESPHome code that runs on a Mac or Linux computer.

**What was tested:** the built bridge against that pretend box (ESPHome
2026.12.3, encrypted): adding it, a wrong key, live readings, a power cut and
coming back. Finding boxes was tested with a made-up announcement. No ESP32,
radar or Raspberry Pi has been involved yet.

## Step 2: who is who

Radars see bodies, not names. Every box also passes on the Bluetooth it
hears, and the bridge compares how strongly each one hears a phone.

- **Recognising a phone.** Phones change their Bluetooth address every few
  minutes. With the phone's key (its IRK) the bridge can tell which addresses
  are that phone. On the setup page's **People** card, type a name and the
  key. For an iPhone it's the same **Remote IRK** the README guide's step 9
  finds in a Mac's Keychain.
- **Picking the room.** The box that hears the phone best wins. A phone
  changes room only when another box hears it clearly better for 3 seconds
  (12 when there's nothing to compare with). After 2 minutes of silence it's
  "not home". These numbers are in `apps/bridge/src/phones/rooms.ts`, and are
  guesses until there are real boxes to tune them on.
- **After that, nothing is new.** Names on dots and activity history work from
  the room, exactly as they do with Bermuda.
- **It takes Bluetooth away from Home Assistant.** A box gives its Bluetooth
  to one listener, the newest. Once a phone is added here, Bermuda stops
  hearing through those boxes. With no phones added, the bridge leaves
  Bluetooth alone. To go back: remove the phones here (or stop the bridge),
  then reload the boxes in Home Assistant.

**What was tested:** the key check against the Bluetooth specification's own
sample; the ESPHome client reading Bluetooth messages from a stand-in box,
through to a named dot and a saved visit; and 300 simulated walks between two
rooms 7 m apart with a noisy, often silent phone. At least 99% had no false
room changes, and 95% showed the new room within 25 seconds of setting off
(8 of those are the walk). Real walls, pockets and phones will be worse.

**For a kit, the key is the problem.** Buyers won't dig in a Mac's Keychain,
and many have no Mac. A phone hands over its key when it pairs over
Bluetooth, which the community
[IRK Capture](https://github.com/DerekSeaman/irk-capture) program for ESP32
boards uses. The Pi, or a room box, could do the same during setup.

## Before selling

Not legal advice; these are the things to take to someone who knows.

- **Radio rules.** Canada doesn't allow selling a radio device that isn't
  certified, and a US (FCC) approval doesn't count in its place. A product
  built only from certified radio modules generally doesn't need its own
  certification, but still needs labels and some checks
  ([ISED's answers](https://ised-isde.canada.ca/site/certification-engineering-bureau/en/common-questions-and-answers)).
  The radar is a radio too. A quick search found FCC filings for the
  HLK-LD2410's variants but none for the HLK-LD2450: **ask Hi-Link for its
  Canadian and US certificates before settling on it.** The same goes for the
  exact ESP32 board.
- **ESPHome's licence.** Its firmware code is GPLv3: you can sell boxes
  running it, but buyers must be able to get the source and, for a consumer
  product, what they need to install their own version. The room program is
  already public. The bridge only talks to ESPHome over the network.
- **The ESPHome name.** A product name can't contain "ESPHome" unless it ends
  in "for ESPHome" ([rules](https://esphome.io/guides/made_for_esphome/)).
- **The Pi's card.** Raspberry Pi's own
  [rpi-image-gen](https://github.com/raspberrypi/rpi-image-gen) builds custom
  cards and lists the software on them. It doesn't mention safe updates with a
  fallback copy, so step 5 has to choose how to do that.
- **Home Assistant isn't in the kit**, so its name shouldn't be on the box as
  if it were.
