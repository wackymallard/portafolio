# Milestone 9: the Raspberry Pi and the room sensors (Home Assistant version)

Status: draft for the owner's approval. Written 2027-01-02.

## Intent

The owner asked for "the software that will go in my Raspberry Pi that will
control the sensors for the app". They have no hardware yet. When it arrives
they want to go from a blank memory card to their own dot moving on the map,
by following one guide.

Most of the Pi side already exists. The HomeRadar Bridge add-on reads Bermuda
(which room each phone is in) and the LD2450 radars from Home Assistant, runs
fusion, and serves the app. What is missing:

- the program for the room sensors themselves;
- a way to install the add-on that works on today's Home Assistant;
- a way to see whether the sensors are healthy;
- the guide.

This milestone is the **Home Assistant version**, and it comes first. After it
works in the owner's house, a separate project builds a **kit that runs
without Home Assistant**: the Pi gets its own system that replaces Home
Assistant and Bermuda. That kit is out of scope here, but this milestone must
not make it harder (see [Carrying over to the kit](#carrying-over-to-the-kit)).

## Facts this design rests on

All were checked on 2027-01-02 against the projects' own source and docs.

- **Home Assistant now calls add-ons "apps".**
  - They are installed from **Settings → Apps → Install app**.
  - Other repositories are added under **⋮ → Repositories**.
  - A repository is a git URL, optionally followed by `#branch`.
  - Home Assistant looks for app folders anywhere in the repository; it globs `**/config.*`.
  - The local folder for apps is `local_apps` (formerly `addons`).
- **Home Assistant stopped reading `build.yaml` in Supervisor 2026.04.0.**
  - It no longer passes `BUILD_FROM` either.
  - The bridge's current `Dockerfile` uses `FROM $BUILD_FROM` with a `build.yaml`, so **it would fail to build on a current Home Assistant**.
  - The Dockerfile must name its base image itself: `FROM ghcr.io/home-assistant/base:<pinned tag>`.
  - It must also carry `io.hass.*` labels.
- **HACS is built into Home Assistant 2026.11 and later**, as **Settings → Marketplace**.
  - Bermuda is installed from there.
  - There is no "Get HACS" step any more.
- **Home Assistant OS is written with the "Home Assistant Installer" app** on a Mac. It no longer uses Raspberry Pi Imager.
  - Home Assistant recommends a 32 GB or larger A2 microSD card and Ethernet.
- **ESPHome's `ld2450` component has no `throttle` option any more.**
  - Each sensor defaults to one update a second (`throttle_with_priority: 1000ms`).
  - The X and Y sensors of a target are sent separately, so Home Assistant can briefly pair the X of one radar frame with the Y of another.
  - The new **`xy` text sensor** sends `"x,y"` from a single frame, or `"NA"` when the target isn't tracked.
  - `connected` ("Radar Link") is a diagnostic binary sensor for the wiring.
  - `version` gives the radar's firmware. The docs require `V2.02.23090617` or later, updated with the HLKRadarTool phone app.
  - The radar has its own Bluetooth, controlled with a switch.
- **ESPHome `bluetooth_proxy` runs on a plain ESP32** alongside Wi-Fi.
  - Bermuda works from the advertisements it forwards.
- **iPhones change their Bluetooth address.** Home Assistant follows them through **Private BLE Device**, which needs the phone's IRK.
  - On a Mac signed in to the same iCloud account, the IRK is in Keychain Access: search "Bluetooth", then **Show password**, then the **Remote IRK** field. On macOS 26 this is under **Local Items**.
  - Fallback: flash an ESP32 with the community "IRK Capture" ESPHome package and pair the iPhone with it. While it runs that package, the board is not a Bluetooth proxy.
  - Bermuda picks up Private BLE devices automatically.
- **This repository has no `main` branch.** Its default branch is another session's branch. HomeRadar lives on `claude/keen-wright-uy10p4`.

## Goals

1. **One room box program** for an ESP32 + HLK-LD2450. Each box:
   - reports the radar's targets;
   - is a Bluetooth proxy for Bermuda;
   - reports its own health.
2. **An app install that works on current Home Assistant.** It is added once from a repository link, and updates appear in Home Assistant like any other app's.
3. **A "Room sensors" check on the bridge's setup page.** It says, for each box, whether it is working, and what to do when it isn't.
4. **A guide in the README, "From a blank memory card to your dot on the map".** It covers shopping, wiring, installing and checking, written for an iPhone owner with a Mac.
5. **The bridge reads the `xy` sensors**, so X and Y always come from the same radar frame. It still reads separate X/Y sensors for anyone with their own ESPHome setup.

## Non-goals

- The kit without Home Assistant, and any Home Assistant replacement.
- Changing radar settings (zones, sensitivity, presence timeout) from HomeRadar. These stay on the box's page in Home Assistant.
- An Android walkthrough. The guide keeps a short Android note and links to Home Assistant's docs; the main path is the owner's iPhone.
- Automatic publishing from GitHub Actions (see Approaches).
- A one-click "install from the browser" page for ready-made firmware. That belongs to the kit.
- Tuning fusion numbers. That waits for real hardware, per the existing checklist.

## Anti-goals

These would make it a failure even if everything technically works:

- **Anything that sends data out of the house.**
  - The room boxes talk only to Home Assistant.
  - The setup page check uses only what Home Assistant already has.
  - Publishing uses only GitHub, which the Pi already pulls from.
- **Secrets in the repository.** Wi-Fi passwords and ESPHome API keys live only in ESPHome's `secrets.yaml` on the Pi.
- **A guide that needs a terminal or SSH.** Every step is done in a browser, Home Assistant, the Mac's Keychain Access, or the HomeRadar app.
- **Wearing out the memory card.** Home Assistant must not save every radar reading to its database.
- **Breaking existing setups.** The bridge must keep working with radars that only have `_target_N_x` / `_y` sensors, as it does today.

## Approaches

The owner decided:

- Home Assistant first, the kit after.
- A step-by-step guide in the README.
- They carry an iPhone.

The owner left the rest to the builder; those choices are marked as such.

**How each box gets its program** (builder's call):
- **Chosen: one shared ESPHome file**, pulled in by a short per-room file in ESPHome Device Builder on the Pi.
  - First install with the box plugged into the Pi's USB port. After that, updates go over Wi-Fi.
  - Why: one place to fix things, and no extra tools on the Mac.
  - The first build on a Pi 5 is slow (about 10 minutes); say so in the guide.
- Rejected: prebuilt firmware with a one-click web install page. It needs firmware built and hosted for every release, which is kit work.
- Rejected: everyone copies a full YAML file into ESPHome. Fixes would never reach their boxes.

**How the app reaches the Pi** (builder's call):
- **Chosen: a release branch, `homeradar-release`, in this repository.**
  - It holds only what the Pi installs: `repository.yaml`, the app folder with the bridge already built, and the ESPHome room file.
  - It is added in Home Assistant as `https://github.com/wackymallard/portafolio#homeradar-release`. Home Assistant clones only that branch, shallow, so the rest of the repository isn't downloaded.
  - A script builds and pushes it. Publishing is a deliberate act, like an App Store release: it happens only when the owner says so.
  - Why: the built bridge isn't in git (it's ignored), the repository has no `main`, and a separate repository would need the owner to create one.
- Rejected: copying the app folder onto the Pi over Samba, as the README says today. Every update would be manual.
- Rejected: a GitHub Action that publishes on every push.
  - With no `main`, it would have to publish from a session branch.
  - A manual "Run workflow" button only works for workflows on the default branch.
  - Revisit for the kit.
- Rejected: a separate GitHub repository. It's cleaner for a public product, but the owner has to create it. Revisit for the kit.

**Where radar data goes** (builder's call):
- **Chosen: through Home Assistant, as today.**
- Rejected: radars talking straight to the bridge. That is the kit's job. Doing it now adds untested code exactly where nothing can be tested without hardware.

## The design

### What to buy (goes in the guide)

Per house:

- Raspberry Pi 5, 4 GB or more of memory.
- The official 27 W USB-C power supply.
- A case with a fan.
- A 32 GB or larger microSD card rated A2.
- An Ethernet cable, and a microSD reader if the Mac has none.

Per room:

- An **ESP32 "D1 Mini" board (ESP32-WROOM-32, USB-C)**. This is the builder's pick: it's small, cheap, and what Bermuda's author uses.
- An **HLK-LD2450** with its cable.
- 4 female-to-female jumper wires.
- A USB-C power adapter and cable.
- Optionally, a small case. The radar faces into the room through plastic, not metal.

The owner can also use a spare ESP32 for the IRK fallback, but doesn't need one: a box can run IRK Capture first and be turned into a room box afterwards.

### The room box program

**Files**, in a new `HomeRadar/esphome/` folder:

- **`homeradar-room.yaml`**: the shared package.
- **`example-room.yaml`**: the per-room file the owner copies into ESPHome Device Builder, about eight lines:

  ```yaml
  substitutions:
    name: kitchen-radar
    friendly_name: Kitchen Radar
  packages:
    homeradar:
      url: https://github.com/wackymallard/portafolio
      ref: homeradar-release
      files: [esphome/homeradar-room.yaml]
  ```

  plus the `wifi`/`api` secrets lines, if the package can't carry them. The long `url`/`ref`/`files` form is used because branch names with `/` don't fit the `github://` shorthand.

**The shared package holds:**

- ESP32 with the ESP-IDF framework.
- Wi-Fi from `!secret wifi_ssid` / `!secret wifi_password`, plus a fallback hotspot and captive portal.
- The `api` with an encryption key from `!secret`. Each box gets its own key, generated by Device Builder's new-device wizard; the builder checks whether the per-room file or the package holds it.
- `ota`, and a logger at WARN.
- **Radar connection:** `uart` at 256000 baud, parity NONE, stop bits 1, on hardware UART2.
  - The D1 Mini's IO16 (RX) goes to the radar's TX.
  - The D1 Mini's IO17 (TX) goes to the radar's RX.
  - The radar takes 5 V and GND.
  - Pins are set by substitutions, so another board only changes two lines.
- **Radar readings:**
  - `ld2450` with `xy` text sensors for targets 1–3, named `Target 1 XY` and so on.
  - Filters: `timeout: 1s` and `throttle_with_priority` at **250 ms** (about 4 readings a second), with `"NA"` let through at once. Fusion is tuned for 4 a second.
  - No separate X/Y sensors. Fewer entities means fewer writes.
- **Radar diagnostics:**
  - the `connected` binary sensor, named `Radar Link`;
  - the `version` text sensor, named `Radar Firmware`;
  - the radar's `bluetooth` switch, named `Radar Bluetooth`;
  - the radar's `restart` button.
- **Bluetooth proxy:**
  - `esp32_ble_tracker` and `bluetooth_proxy` with `active: false`. Bermuda needs only advertisements; passive leaves more radio time for Wi-Fi. This is the builder's call.
  - A template sensor, `Bluetooth Heard`: advertisements counted by `on_ble_advertise` over the last minute, published every 60 s.
- **Box health:**
  - `wifi_signal`, named `WiFi Signal`, every 60 s;
  - `uptime`;
  - a `restart` button;
  - `esphome: project:` set to `homeradar.room_box` with a version, so the bridge can tell which program version a box runs.

**Entity names this produces** for a box named `kitchen-radar`:

| Entity | What it is |
| --- | --- |
| `sensor.kitchen_radar_target_1_xy` … `_3_xy` | Targets 1–3 |
| `binary_sensor.kitchen_radar_radar_link` | Whether the radar answers |
| `sensor.kitchen_radar_radar_firmware` | Radar firmware version |
| `sensor.kitchen_radar_wifi_signal` | Wi-Fi signal |
| `sensor.kitchen_radar_bluetooth_heard` | Bluetooth advertisements heard in the last minute |
| `switch.kitchen_radar_radar_bluetooth` | The radar's own Bluetooth |

**Area:** the box's device is given the room's area in Home Assistant. One step does two jobs:
- Bermuda uses the proxy's area to place phones;
- the bridge uses the radar's area to suggest its room.

### Bridge changes

**Discovery** (`packages/core/src/home/discovery.ts`):

- A radar is a prefix that has either `_target_1_xy`, or both `_target_1_x` and `_target_1_y`.
- `watchedEntityIds` adds `_target_N_xy` for all three targets, and the health entities above, when they exist.

**Reading** (`readRadarFrame`):

- Prefer `_target_N_xy`:
  - `"NA"` or `"0,0"` means no target;
  - `"x,y"` is parsed as integers;
  - anything else is ignored, and the target counts as "not available".
- If a target has no `xy` sensor, fall back to `_x`/`_y` as today.
- `updatedAt` takes the newest `last_updated` of whichever sensors were read.

**Health** (a new core module, pure functions, tested). For each radar, from entity states and a per-radar count of target updates in the last 60 s (kept by the bridge as events arrive), it returns one of:

- **Offline:** all its entities are `unavailable`, or it has no state. Also says since when.
- **Radar not answering:** Radar Link is off. Check the 4 wires, and that TX and RX are crossed.
- **Working**, with:
  - readings in the last minute, shown as per second;
  - when it last saw someone;
  - the Wi-Fi signal in words: good above −67 dBm, fair down to −80, weak below that;
  - Bluetooth heard in the last minute.

It also returns warnings:

- no area in Home Assistant;
- not placed on the plan (shown today already);
- radar firmware older than `V2.02.23090617`;
- Radar Bluetooth still on (say how to turn it off);
- no Bluetooth heard for a whole minute while online;
- weak Wi-Fi.

A diagnostic that doesn't exist (someone's own YAML) is simply not shown. It never counts as a fault.

**Setup page:** "Radars found" becomes **Room sensors**, one row per box:

```
Room sensors
● Kitchen Radar · Kitchen · placed on Main     4.0 readings/s · Wi-Fi good · hearing Bluetooth
● Office Radar  · ⚠ no area                    Radar not answering: check the 4 wires (TX↔RX crossed)
○ Loft Radar    · Loft                          Offline since 14:02: check its power and Wi-Fi
  ⚠ Kitchen Radar: radar firmware V1.02 is too old. Update it with the HLKRadarTool app (guide step 7).
```

When no phone sensors are found, the "Phone sensors found" card adds an iPhone hint: set up Private BLE Device first, then track it in Bermuda (guide steps 9–10).

**Pretend Home Assistant** (`apps/bridge/src/testing`):

- Radars publish `_target_N_xy` plus the health entities.
- One sample radar is missing its area.
- A flag (or a second sample) keeps a radar with the old `_x`/`_y` sensors only, so both paths stay exercised.

**Privacy inventory** (`docs/PRIVACY.md`): add rows for what the bridge now reads, all of it staying on the Pi and in memory only:

- Wi-Fi signal;
- the Bluetooth-heard count;
- radar link;
- radar firmware version.

The app's privacy label does not change.

### The app install and the release branch

**Fix the packaging** (`apps/bridge/addon`):

- The `Dockerfile` uses `FROM ghcr.io/home-assistant/base:<pinned tag>`. Use the newest tag whose Alpine has Node 22 or later, and record the tag.
- It gets `LABEL io.hass.version`, `io.hass.type="app"`, `io.hass.arch="aarch64|amd64"`.
- Drop `build.yaml`.
- Bump `config.yaml` to 0.9.0.
- Add `icon.png` (128×128) and `logo.png` from the existing app icon.
- Update `DOCS.md` wording from "add-on" to "app".

**Release script** (`pnpm release:pi`, in `scripts/`):

1. Runs `pnpm addon`.
2. Assembles a folder:
   - `repository.yaml`: name "HomeRadar", the repository URL, maintainer "HomeRadar" with no person's name or email;
   - `homeradar_bridge/`: the app folder with `app/` built;
   - `esphome/homeradar-room.yaml` and `esphome/example-room.yaml`;
   - a short `README.md` saying what the branch is.
3. Commits it as the single new commit on top of `homeradar-release`. It creates the branch as an orphan if it doesn't exist.
4. Pushes **only when called with `--push`**.

The script refuses to run if:
- the working tree has uncommitted changes;
- the app version already exists on the branch.

It is tested against a local bare repository. The builder runs it with `--push` only after the owner approves a release.

**Guide link:** "add repository" uses a my.home-assistant.io link with the branch URL, and the manual steps are written next to it. The builder checks the redirect's current name.

### The guide

The guide is a new README section near the top, **"From a blank memory card to your dot on the map"**. Each step has a "You should see" line and a "If not" line. Details that already exist elsewhere in the README (placing radars, finding entity names, the hardware checklist) are linked, not repeated.

**0. What to buy.** The list above, with the reason for each part.

**1. Install Home Assistant OS.**
- Home Assistant Installer on the Mac, then **Raspberry Pi & other boards**, then Pi 5.
- Use Ethernet.
- Wait about 20 minutes on first start.

**2. First start.**
- Create the account.
- Create one **area per room** you'll draw in HomeRadar, named as you'll name the rooms.
- Give the Pi's own Bluetooth an area too: the room the Pi sits in.

**3. Install ESPHome Device Builder** from **Settings → Apps**.

**4. Build a room box.**
- The wiring diagram: 4 wires, TX↔RX crossed.
- Check the Wi-Fi is 2.4 GHz.

**5. Give the box its program.**
- In Device Builder: **New device**, then name it `<room>-radar`.
- Replace the contents with the example file, keeping the generated key lines.
- Plug the box into the Pi.
- **Install → Plug into the computer running ESPHome Device Builder.**
- Backup path: **Manual download**, then ESPHome Web in Chrome on the Mac.

**6. Add it to Home Assistant.**
- It appears under **Settings → Devices & services** as discovered.
- Add it, and give its device the room's area.

**7. Check the radar.**
- Radar Firmware shows `V2.02.23090617` or later. If older, update it with the HLKRadarTool app on the iPhone.
- Then turn **Radar Bluetooth** off.

**8. Stop Home Assistant saving radar readings.**
- Install the **File editor** app.
- Add the `recorder: exclude: entity_globs:` block for `sensor.*_target_*` to `configuration.yaml`.
- Restart.

**9. Your iPhone's Bluetooth key.**
- On the Mac: Keychain Access, following the steps above.
- Then **Settings → Devices & services → Add integration → Private BLE Device**, and paste the key with the iPhone nearby.
- Fallback: IRK Capture on a box before step 5.

**10. Bermuda.**
- **Settings → Marketplace**, search Bermuda, **Download**, restart if asked.
- Add the Bermuda integration.
- In its options, track the iPhone's Private BLE device.
- You should see a `sensor.<name>_area` that names the room you're in.

**11. HomeRadar.**
- Add the repository link, install **HomeRadar Bridge**, and start it.
- Open **HomeRadar** in the sidebar.
- **Room sensors** is all green. Fix anything it flags.
- Add yourself under **Phone sensors found**.

**12. The app.**
- Pair with the bridge.
- Draw or trace your floors, place each radar on its wall, and link each room to its area.

**13. Walk around.** Your dot follows you. Then work through the existing "When your radars and Pi arrive" checklist and report back.

Repeat steps 4–7 for each room. The old "As an add-on" README section is replaced by a link to step 11.

## Carrying over to the kit

- The room box program uses only ESPHome's native API and Bluetooth proxy, which any program can talk to, not just Home Assistant. The kit's own Pi software can use the same boxes without reflashing.
- The health rules are pure functions over "entity-like" readings, so the kit can feed them from its own source.
- The release branch layout is the seed of the kit's update channel.

## Testing, and what can't be tested here

**Tested in this container:**
- Unit tests for `xy` parsing, discovery of both radar styles, and every health rule.
- Bridge tests with the pretend Home Assistant.
- A browser screenshot of the setup page's Room sensors card.
- The release script against a local bare repository.
- `esphome config` on the room file with the package included locally.

**Attempted and reported either way:**
- `esphome compile`. It needs PlatformIO downloads that may be blocked here.
- A Docker build of the app for aarch64, if Docker and emulation are available.

**Not testable without hardware** (these go in the README's untested list):
- Home Assistant OS on the Pi, and the Installer app.
- Adding the repository and installing the app in a real Home Assistant.
- Flashing over the Pi's USB, the wiring and the pins.
- The real radar's `xy` output and 250 ms rate.
- The Bluetooth-heard count.
- The IRK steps, Private BLE Device and Bermuda with an iPhone (iPhones may go quiet when locked).
- The recorder exclusion actually taking effect.
- Whether Wi-Fi and Bluetooth together on one ESP32 stay reliable.

## Left to the builder

- The pinned base image tag, and whether Node 22 or a newer Node ships with it.
- The exact my.home-assistant.io redirect for adding a repository.
- Whether the API key and Wi-Fi secrets sit in the per-room file or the package.
- Thresholds that aren't stated above. Keep them in one constants block, easy to tune when hardware arrives.
- Where the release script lives, and its exact flags, within the rules above.
- Wording on the setup page and in the guide, in the README's existing plain style.

## Done means

- All of the above is built.
- All tests pass.
- The README guide and untested list are updated, and `PRIVACY.md` is updated.
- Milestone 9 is committed and pushed to `claude/keen-wright-uy10p4`.
- The `homeradar-release` branch is built locally and ready, and pushed only when the owner says to publish.
