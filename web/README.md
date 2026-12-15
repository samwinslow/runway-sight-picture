# Runway sight picture (JavaScript)

Port of `../runway_view.py` with every attribute configurable. No dependencies, no build step.

## Interactive page

Open `index.html` directly in a browser (works from `file://`; no server needed).

- **Quick presets** (top of the sidebar) apply a whole parameter set in one click. Presets live in
  `presets.js`; add an entry (name + params, e.g. from **Copy params JSON**) to add a button.
- **Show advanced options** (bottom of the sidebar, remembered per browser) reveals the
  centerline, digit size/spacing/strokes, glyph shape, horizon, top-down and glyph-sheet settings,
  the Glyph sheet tab, the Copy params JSON button, and **Image → Show parameter
  values on image** (caption, eye-level line, visible-horizon label, camera-pitch marker; off by
  default, and never drawn in the app while advanced options are hidden). Hidden settings still apply.
- **Image → Show pitch/azimuth ticks** (off by default) turns the angle scales on or off.
- Every parameter has a slider and a number box, grouped in the sidebar. Changed values are
  highlighted and have a ↺ reset.
- Eye height, glidepath angle and along-track distance (eye to threshold) are tied by
  height = (distance + aim point) × tan(glidepath). **Position Options** picks which one is calculated
  from the other two; its row is locked and shows the computed value.
- **Runway slope** (%, positive = rising away from the approach end). Eye height is measured
  above TDZE (highest point in the first 3,000 ft); the glidepath passes through the aim point on
  the sloped surface, so height = (distance + aim point) × tan(glidepath) + (aim elevation − TDZE).
- **Stripes and markings** (below the Designator (numbers) group). **Runway type** presets the rest: Visual = numbers
  and centerline only; Nonprecision adds threshold stripes; Precision adds touchdown-zone bars every
  500 ft (3, aiming point, 2, 2, 1, 1 per side) and the two aiming-point bars at 1,000 ft. Each
  can be changed afterwards. Threshold stripes: Off / Auto (count by width: 60 ft: 4, 75: 6,
  100: 8, 150: 12, 200: 16) / Manual. Lateral sizes of the TDZ and aiming-point bars scale with
  runway width; marks that would pass mid-runway are left out. All drawn at both ends. JS only.
- **Designators** at both ends: the opposite end is the reciprocal (±18, e.g. 36/18, 09/27) and
  is drawn rotated 180° at the far end. Editing either box fills in the other; empty = none.
- **Animate distance to 0** (below along-track distance, when height or glidepath is derived)
  counts the distance down to 0 in real time at the configured ground speed (default 70 kt,
  6076 ft per NM), holding the glidepath (height derived) or the height (glidepath derived).
- **Visual glidepath aid**: Off / PAPI / VASI with 2 or 4 lights, its own glidepath angle (text box),
  side, position and spacing. Each unit is white when the eye is above its setting angle and red
  below (PAPI 4: +30′/+10′/−10′/−30′; PAPI 2: ±15′; VASI near bar −15′, far bar +15′). The angle
  is measured along the runway (lateral offset does not change it), so on a 3° PAPI the
  transitions are at 3.5°, 3.17°, 2.83° and 2.5° from the light bar. The caption
  states what the eye sees. Lights are drawn to scale, with a configurable minimum drawn size.
- Tabs: **Pilot's view** (perspective), **Top-down** (orthographic) and **Glyph sheet** (all
  ten designator digits, to scale).
- **Copy link** puts the current settings in the URL; **Download SVG** (centered below the image) saves the current view.

The perspective image is exact when viewed with its width W at a distance of
0.866 × W (for the default 60° FOV; shown in the caption for any FOV).

## Command line

```
node cli.js [--out DIR] [--params file.json] [--KEY=value ...]
node cli.js --help          # list every parameter with its default
```

Writes `runway_view.svg`, `runway_plan.svg` and `runway_glyphs.svg`, and prints the caption
angles. With the same parameters the output matches the Python script's to the printed
precision.

## Files

- `runway.js`: parameter definitions, geometry, typeface and SVG rendering (browser global
  `RunwayView`, or `require('./runway.js')` in Node).
- `app.js`, `index.html`: the interactive page; `presets.js`: the Quick presets.
- `cli.js`: Node command-line renderer.

## Differences from the Python script

- Ground polygons are clipped at a near plane before projection, so the eye can be past the
  threshold or over the runway without breaking the drawing.
- Azimuth and pitch scale ticks are generated for the actual field of view, and only ticks
  inside the image are drawn.
- Designator characters other than 0–9 are skipped with a warning instead of raising an error.
- The visual glidepath aid (PAPI / VASI) exists only in the JS version.
