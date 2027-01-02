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
| 2 | The Pi works out who is who from their phones (Bermuda's job today) | **Built**, see below. Not tried with a real phone |
| 3 | Setup from the app, for a Pi with no screen, including getting a phone's key without a Mac | **Built**, see below. Not tried with a real Pi or phone |
| 4 | Room boxes that arrive programmed: join Wi-Fi from the phone, each with its own key on a sticker, updates from the Pi | **Built**, see below. Not tried on a real ESP32 |
| 5 | A ready-made memory card for the Pi that starts HomeRadar by itself and updates safely. Also: a way to reset a Pi whose only owner phone is lost (see step 3) | **Built**, see below. Not tried on a real Pi |
| 6 | A few kits in other people's homes | Next, once your own kit works at home |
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

Step 3 gets the key without a Mac.

## Step 3: setup from a phone

- **The setup code.** `pnpm --filter @homeradar/bridge setup-code` prints a QR
  code for the sticker (with the bridge stopped). A Pi with a screen also
  shows it on the setup page. The first phone to scan it, with the phone's own
  camera or in the app, becomes an **owner**. Then the code stops working.
- **The app's Set up screen** (start screen, **Set up boxes, people and
  phones**). An owner adds and removes room boxes, people and other phones,
  and can make another phone an owner. Other phones only see the map. It works
  at home only, not through the relay.
- **A phone's key by Bluetooth.** **Add a person** makes the Pi show up in
  that phone's Bluetooth settings as "HomeRadar" and a number. Tap it, tap
  Pair, and the Pi reads the key and forgets the phone. It does what
  [IRK Capture](https://github.com/DerekSeaman/irk-capture) does on an ESP32,
  including calling itself a heart rate monitor, which iPhones list.

**Turning on the Bluetooth part** on a Raspberry Pi (step 5's card will do
this by itself). The helper needs root, so give it a copy only root can change,
and allow only that. Replace `pi` with the account that runs the bridge:

```bash
sudo apt install python3-dbus python3-gi
sudo install -D -o root -g root -m 755 apps/bridge/scripts/phone-key.py /opt/homeradar/phone-key.py
echo 'pi ALL=(root) NOPASSWD: /usr/bin/python3 /opt/homeradar/phone-key.py ""' | sudo tee /etc/sudoers.d/homeradar
sudo visudo -c
```

Then in `.env`:
`BRIDGE_PHONE_KEY_COMMAND=sudo -n /usr/bin/python3 /opt/homeradar/phone-key.py`

**Limits for now**

- A lost phone: if it was the only owner, only the setup page on the Pi
  itself can make a new setup code. So make a second phone an owner. Step 5's
  card has a reset for this, and for a second-hand kit.
- Remote access and pairing wall screens are still on the setup page only.
- Anyone within Bluetooth range could pair during the 3 minutes it waits, and
  would be added under that person's name. Check the phone itself says it
  paired; if not, remove the person and try again.

**What was tested:** the built bridge and the app's web version together, from
the printed setup code to a connected (pretend) room box, a person added over
Bluetooth, and a second phone approved. The Bluetooth helper ran against a
stand-in for the Pi's Bluetooth service (`apps/bridge/scripts/tests`), with
the key and address from the Bluetooth specification's sample. Someone in the
middle of the setup exchange was tried too, and got nowhere. **Not tested:** a
real iPhone pairing with a real Pi, which is the riskiest part, and scanning
with a camera.

## Step 4: room boxes that arrive programmed

**For the buyer.** On **Set up**, tap **Add a room box** and scan the sticker
on the box (the phone's own camera works too). Pick the room, type the Wi-Fi
name and password, and plug the box in near the Pi. The app says when it has
joined. To move a box to new Wi-Fi, unplug it, plug it back in and scan it
again. When the Pi has a newer program, the box gets an **Update** button.
Nothing updates by itself.

**How it works**

- Every box runs the same program, `esphome/kit/room-box.yaml`, with no Wi-Fi
  or key in it. The box's own key is written beside it when it's made. The
  sticker holds that key and the box's address.
- The phone sends the Wi-Fi password to the Pi encrypted. The Pi passes it to
  the box over Bluetooth, with the open
  [Improv](https://www.improv-wifi.com/ble/) method, and doesn't keep it.
- Updates use ESPHome's own method, encrypted with the box's key. The bridge
  only updates boxes made this way: one programmed from an ordinary ESPHome
  file would lose its Wi-Fi and key.

**Making boxes** (on a computer, with each ESP32 plugged in by USB)

```bash
pip install esphome esptool esp-idf-nvs-partition-gen segno
esphome compile esphome/kit/room-box.yaml   # says where it put the files
python3 esphome/kit/make-box.py make <that folder>/firmware.factory.bin --stickers stickers/
```

This erases the ESP32 first. Print the sticker, stick it on **that** box, and
delete the picture: the sticker is then the only copy of the key. A box whose
sticker is lost has to be made again, so put a second one in the leaflet.

**Making an update.** Raise `version` in `room-box.yaml`, compile, then run
`make-box.py pack <that folder>/firmware.ota.bin --version 1.1.0 --out
box-program/` with that same version. Put the folder on the Pi and its path in
`BRIDGE_BOX_PROGRAM_DIR`.

**Turning on the Wi-Fi part** on a Raspberry Pi (step 5's card will do this by
itself). It doesn't need root. Replace `pi` with the account that runs the
bridge, then restart the Pi:

```bash
sudo apt install python3-dbus python3-gi
sudo install -D -o root -g root -m 755 apps/bridge/scripts/box-wifi.py /opt/homeradar/box-wifi.py
sudo usermod -aG bluetooth pi
```

Then in `.env`:
`BRIDGE_BOX_WIFI_COMMAND=/usr/bin/python3 /opt/homeradar/box-wifi.py`

**Limits for now**

- **Improv isn't encrypted.** Someone within Bluetooth range with the right
  equipment, listening at that moment, could read the Wi-Fi password.
- For 30 minutes after it's plugged in, a box without Wi-Fi accepts Wi-Fi from
  anyone in Bluetooth range. They still couldn't read it without its key.
- Boxes only use 2.4 GHz Wi-Fi.
- Anyone who can read a sticker and is on the same Wi-Fi can read that box.
- A box that fails to start 10 times in a row goes into ESPHome's safe mode.
  There, its update password is a fixed one that's public in our code, so
  someone on the same Wi-Fi could replace its program.

**What was tested:** the built bridge and the app's web version together: the
sticker's link, a wrong Wi-Fi password, the right one, the box connecting, and
an update from 1.0.0 to 1.1.0 that kept its key. The box was real ESPHome code
running on a computer. The Bluetooth part ran against a stand-in for the Pi's
Bluetooth service and for the box's Improv. An update with the wrong key, or
with no encryption, was refused. Espressif's own tool found the key in the
storage `make-box.py` makes, and a QR reader read the sticker. **Not tested:**
compiling the program for an ESP32, or running it on one. The open questions
there are whether Improv, listening for phones and the radar fit in its memory
together, and the Pi reaching a real box over Bluetooth.

## Step 5: the ready-made memory card

**For the buyer.** Plug the Pi in and wait about two minutes. Then, with the
HomeRadar app installed:

1. Scan the sticker's first code to join the Pi's own Wi-Fi, "HomeRadar" and a
   few letters. If the phone says it has no internet, stay on it. With a
   network cable in the Pi, skip this.
2. Scan the second code and tap Pair.
3. Pick your Wi-Fi and type its password. The Pi moves over; put the phone back
   on your Wi-Fi too. If the password was wrong, the Pi's own Wi-Fi comes back.

Later, if your Wi-Fi is gone for three minutes (a new router, a new home), the
Pi's own Wi-Fi comes back so you can do step 3 again.

**The Pi's power button**

| Press | What happens |
| --- | --- |
| Once | Shuts down safely |
| 5 to 7 times, quickly | Forgets every phone and the activity history. Rooms, boxes and people stay. The sticker's second code works again |
| 10 times or more, quickly | Erases everything, the Wi-Fi too: for giving the kit away |

**Updates.** The card holds the whole system twice. An update goes onto the
copy that isn't running, is checked, and is started once as a trial. If
HomeRadar works for 30 seconds the Pi keeps it. If not, or if the power goes
out, it goes back to the version it had. Updates have to be signed with your
key. The Pi asks for one only when an owner opens Set up, and installs it only
when they tap Update. Each update is a new build of the card, so it brings
Debian's security fixes with it.

**What's on it.** Debian 13 with Raspberry Pi's own kernel, made with Raspberry
Pi's [rpi-image-gen](https://github.com/raspberrypi/rpi-image-gen), plus
Node.js and the bridge. Nobody can log in: it has no password and no SSH. The
system can't be changed while it runs; your data is in a separate part. The
bridge runs without special rights. A small program of ours that has them
(`homeradar-system.py`) does the Wi-Fi, updates and button.

**Making a card**

1. Once: make your signing key (see the top of `kit/card/pack-update.py`).
   Without it, cards work but can't be updated later. **Keep the private key
   off GitHub and back it up.** If it's lost, kits already sold can't be
   updated.
2. Build, on 64-bit Linux: `kit/card/build.sh 1.0.0 https://your.site/homeradar/`.
   The address is where updates will be; leave it out for none. It can't be
   changed on cards already made, except by an update.
3. Write `kit/card/out/homeradar-card-1.0.0.img.xz` to a card with Raspberry Pi
   Imager: **Use custom**, and no to changing settings. 8 GB or larger.
4. Take the card out and put it back in. On a Mac:
   `pip3 install segno`, then `python3 kit/card/make-card.py /Volumes/BOOTCONFIG`.
   It gives the card its own setup code and makes the sticker. Print it, stick
   it on that Pi, delete the picture.

**Making an update.** Build the next version, run `kit/card/pack-update.py`,
and put its files at the updates' address, `homeradar-card.json` last.

**Limits for now**

- Raspberry Pi 5 only, because of its power button and how it starts.
- The card isn't encrypted. Someone who takes it can read what's on it,
  including the Wi-Fi password and the setup code.
- Anyone who can press the button and read the sticker can take over the kit.
  They'd see the rooms and people, but not the history.
- An update has to be able to read the older version's data, and the other way
  round, or going back won't work.
- A card that can't start at all has nothing to fall back on if both copies are
  damaged: write it again.
- The Wi-Fi country is set to Canada in `kit/card/config/homeradar-card.yaml`.

**What was tested:** the real card was built and started on an imitated ARM
computer, with the card's own start-up files and pretend Wi-Fi radios, but not
the Pi's own kernel. Nothing failed to start. It took its name and setup code
off the small drive, put up its own Wi-Fi, and a pretend phone joined that with
the password and reached the bridge. A wrong home Wi-Fi password was reported
and the Pi's own Wi-Fi came back; the right one worked. After the power was cut,
its settings and Wi-Fi were still there. A signed update downloaded, was written
to an emptied second copy, was started as a trial, and was kept. The codes and
Wi-Fi passwords weren't in the log. Going back from a bad update and the power
button's resets are only covered by the automatic tests with a pretend card.

**Not tested:** a real Raspberry Pi 5. That covers its kernel, Wi-Fi and
Bluetooth, the power button, and whether its own start-up program switches
between the two copies (the test did that by hand). Also an iPhone staying on a
Wi-Fi without internet, and a download that stops halfway on a slow connection.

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
  already public, and a box can be reprogrammed over USB. The bridge only talks to ESPHome over the network.
- **The ESPHome name.** A product name can't contain "ESPHome" unless it ends
  in "for ESPHome" ([rules](https://esphome.io/guides/made_for_esphome/)).
- **The Pi's card.** Raspberry Pi's own
  [rpi-image-gen](https://github.com/raspberrypi/rpi-image-gen) builds custom
  cards and lists the software on them; step 5 uses it. The card is full of
  other people's open-source software: its licences are in `/usr/share/doc` on
  the card, and for the GPL parts buyers must be able to get the source.
- **Home Assistant isn't in the kit**, so its name shouldn't be on the box as
  if it were.
