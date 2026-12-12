# Dash Cam HUD

A browser app that draws a navigation-style heads-up display over dash cam footage:

- **Turn-by-turn directions:** the next maneuver, the distance to it, and the street name.
- **Directions on the road:** glowing chevrons drawn in perspective on the lane ahead, curving into the upcoming turn.
- **Speed:** a gauge that turns red when you are over the speed limit, plus a speed limit sign.
- **Location:** current street, coordinates, date and time.
- **Trip:** time and distance remaining, and arrival time.
- **Minimap:** heading-up, with the travelled and remaining route.

![Preview](docs/preview.png)

## Run it

Open `index.html` in a browser. There is nothing to install or build, and it works offline.

It starts with a **sample drive**: a generated 3.2 km route with five maneuvers, rendered as a simple 3D road scene so everything can be tried without footage. Press **Play** or the space bar.

## Use your own footage

1. **Load video…** to pick your dash cam clip.
2. **Load GPX…** to pick the GPS track from the same drive.
   - Many dash cams (and phone GPS logger apps) can export GPX.
   - Speed is read from `<speed>` if present, otherwise computed from position and time.
   - Turns are detected automatically from changes in direction.
3. Adjust **GPS offset** until the overlay matches the video. If the GPS log started 10 s before the video, use `10`.
4. Drag **Horizon** to the horizon line in your video so the road chevrons sit on the road.
5. **Record WebM** to save the video with the overlay.

**Download sample GPX** saves the sample drive as a GPX file, which is a handy example of the expected format.

## How it works

- GPS points are converted to a local flat frame in metres and smoothed into a centre line. Each moment of video maps to a distance along that line.
- The road chevrons are points on the route ahead, transformed into the camera's frame (camera height 1.35 m, right-hand lane) and projected with a pinhole camera model. With real video the projection is only as good as the horizon setting and GPS accuracy.
- Export uses `canvas.captureStream()` with `MediaRecorder`, so it records in real time.

## Limitations and ideas

- GPX files have no street names or speed limits, so those panels show "Unknown road" and no limit sign. Next step: look them up from OpenStreetMap (Nominatim / Overpass).
- Directions come from the recorded track itself. Planning a route to a typed destination would need a routing service such as OSRM or GraphHopper.
- Read GPS embedded in dash cam files (for example GoPro GPMF, or Garmin/Viofo metadata) directly.
- Use lane detection so the chevrons follow the real lane instead of a fixed camera model.
