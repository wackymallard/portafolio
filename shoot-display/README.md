# Shoot Display

A desk display for a 7.5 inch e-ink panel that answers three questions at a glance: **what am I shooting today, when do I have to leave, and what will the light and weather be like?**

![The day's plan, the next shoot with its leave time, and the weather at each shoot](docs/screens.png)

- **Day** lists each shoot with the drive before it. Finished shoots are crossed out. "Tight" marks a drive that would have to start before the last shoot ends.
- **Next** shows when to leave, large enough to read from across the room.
- **Weather** has the forecast for each shoot, at its place and start time.

Press the button to turn the page. Hold it for a second to update right away.

There are two parts. A script in your own Google account reads your calendar, and the display fetches a small page from it every 10 minutes. There's no server to run.

## What counts as a shoot

- Every event on a Google calendar named **Shoots**.
- On your main calendar, any event with the word **shoot** in its title, such as "Shoot: Loft interiors".

Give the event a **location** to get a drive time. The words photo, video, drone and twilight in its title or description show up as the type of shoot. All-day events and ones you declined are left out.

## 1. Set up the feed

1. Go to [script.google.com](https://script.google.com), start a new project, and paste in [`apps-script/Code.gs`](apps-script/Code.gs).
2. In **Project Settings**, tick **Show "appsscript.json" manifest file**. Replace that file with [`apps-script/appsscript.json`](apps-script/appsscript.json). It limits the script to reading your calendar.
3. Put your home or studio address in `SETTINGS`, near the top of `Code.gs`. The clock, the units and the rules above are there too.
4. Choose **setUp** and press **Run**. Google warns that the app isn't verified, because it's your own: choose **Advanced**, then **Go to** your project. The log shows your `FEED_KEY` and today's page. Check that your shoots are in it.
5. Choose **Deploy > New deployment > Web app**, with **Execute as: Me** and **Who has access: Anyone**. Copy the address that ends in `/exec`.

"Anyone" lets the display in without a Google sign-in. Without the key, the feed gives nothing away, so keep the key private. If it leaks, run **forgetKey**, then **setUp** for a new one.

After you change the script, use **Deploy > Manage deployments > Edit > New version**, or the display keeps getting the old one.

## 2. Set up the board

You need a Waveshare 7.5 inch V2 panel (800 × 480, black and white) and Waveshare's E-Paper ESP32 Driver Board. For another ESP32 board, change the pins in `config.h`.

1. Install [VS Code](https://code.visualstudio.com) with the PlatformIO extension, and open the `firmware` folder.
2. Copy `include/config.example.h` to `include/config.h`. Fill in your Wi-Fi, `FEED_URL` and `FEED_KEY`.
3. Connect the panel's flat cable while the power is off, then plug the board into your computer.
4. Press **Upload** in PlatformIO. The first picture takes up to half a minute.

The page button goes between pin **33** and **ground**. Until you've soldered it, the board's own BOOT button does the same job.

### If something's wrong

| What you see | What to try |
| --- | --- |
| A message on the panel | It says what to fix. |
| Nothing, or a faint or streaky picture | Move the board's small A/B switch to its other position. Waveshare's own guides disagree about which one suits this panel. |
| Ghosts after a page turn | Uncomment `PANEL_GDEY075T7` in `config.h`. Newer panels need it. |
| "Not updated since" at the bottom | The display lost Wi-Fi or the feed over an hour ago. It keeps trying, and it stops showing the plan once the day is over. |
| "Drive not found" | Google Maps doesn't know the event's location. Use a full street address. |

## Good to know

- **Drive times** come from Google Maps, from the last shoot, or from home for the first one and after a gap of over 3 hours. Google doesn't always include traffic, so leave some slack or set `arriveEarlyMinutes`.
- **Weather** is from [Open-Meteo](https://open-meteo.com), under CC BY 4.0. It's free for non-commercial use. If this counts as business use for you, get a paid key and set `openMeteoKey`.
- **If the weather is often missing**, Open-Meteo is refusing the request. It limits free use by internet address, and your script shares Google's addresses with other people's. The feed tries five times, then uses the last forecast for up to 6 hours. A paid key avoids that limit.
- **Privacy:** the page that the display fetches holds names and times, but no addresses unless one is in an event's title. Google Maps gets the addresses. Open-Meteo gets each place to about a kilometer.
- **Golden hour** is when the evening sun drops to 6 degrees above the horizon.

## Tests

`test/run.sh` needs Node 22 and a C++ compiler. It runs the feed against stand-ins for Google's services, then draws every screen to `build/` without a display.

The lettering is [Poppins](https://github.com/itfoundry/Poppins), under the SIL Open Font License. To change sizes, edit `tools/make_fonts.py`.
