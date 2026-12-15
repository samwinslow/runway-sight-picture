/*
 * Runway sight-picture generator: geometry + SVG rendering.
 * Port of runway_view.py. No dependencies; works as a classic <script> (exposes
 * window.RunwayView) and as a CommonJS module in Node (require('./runway.js')).
 *
 * World frame: x right, y up, z forward along the runway centerline, feet. Eye at
 * (LAT_OFFSET_FT, H_FT, 0). Rectilinear (pinhole) projection: X = cx + f*xc/zc,
 * Y = cy - f*yc/zc with f = (W/2)/tan(HFOV/2). Every angle in the perspective image is
 * exact when the image is viewed with its width W at D = (W/2)/tan(HFOV/2).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RunwayView = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- parameters
  // type: 'number' (default), 'text', 'color', 'choice' (options: [value, label][]). min/max are hard limits; step drives the UI;
  // log: true gives the UI slider a logarithmic scale (for wide ranges); noSlider: number box only;
  // activeIf(P): the UI disables the control when it returns false; multipliers: quick ×n buttons.
  const PARAMS = [
    { group: 'Eye & approach', key: 'SOLVE_FOR', label: 'Position Options', type: 'choice', def: 'H_FT',
      options: [['ALONG_FT', 'Distance'], ['H_FT', 'Height'], ['GS_DEG', 'Glidepath']],
      help: 'Choose which of eye height, glidepath angle and distance to threshold is calculated from the other two.' },
    { group: 'Eye & approach', key: 'H_FT', label: 'Eye height', unit: 'ft', def: 100, min: 1, max: 20000, step: 1, log: true,
      help: 'Eye height above TDZE (touchdown zone elevation).' },
    { group: 'Eye & approach', key: 'GS_DEG', label: 'Glidepath angle', unit: '°', def: 3.0, min: 0.1, max: 15, step: 0.1,
      help: 'Angle from the aim point up to the eye.' },
    { group: 'Eye & approach', key: 'ALONG_FT', label: 'Distance to threshold', unit: 'ft',
      def: 100 / Math.tan(3 * Math.PI / 180) - 1000, min: -5000, max: 6076 * 5, step: 1,
      help: 'Horizontal distance from the eye to the threshold, along the extended centerline.' },
    { group: 'Eye & approach', key: 'ANIM_KT', label: 'Animation ground speed', unit: 'kt', def: 70, min: 1, max: 600, step: 1,
      noSlider: true, multipliers: [0.5, 2], activeIf: P => P.SOLVE_FOR !== 'ALONG_FT',
      help: '' },
    { group: 'Eye & approach', key: 'AIM_FT', label: 'Aim point past threshold', unit: 'ft', def: 1000, min: 0, max: 5000, step: 10,
      help: '' },
    { group: 'Eye & approach', key: 'LAT_OFFSET_FT', label: 'Lateral offset', unit: 'ft', def: 0, min: -5000, max: 5000, step: 1,
      help: 'Eye offset from the extended centerline. Positive = right.' },

    { group: 'Camera', key: 'CAM_PITCH_DEG', label: 'Pitch', unit: '°', def: -2.0, min: -85, max: 85, step: 0.1,
      help: '' },
    { group: 'Camera', key: 'CAM_YAW_DEG', label: 'Yaw', unit: '°', def: 0, min: -90, max: 90, step: 0.1,
      help: '' },
    { group: 'Camera', key: 'HFOV_DEG', label: 'Horizontal FOV', unit: '°', def: 60, min: 5, max: 150, step: 1,
      help: '' },

    { group: 'Runway', key: 'RWY_LEN', label: 'Length', unit: 'ft', def: 5000, min: 500, max: 20000, step: 10 },
    { group: 'Runway', key: 'RWY_WID', label: 'Width', unit: 'ft', def: 75, min: 10, max: 400, step: 1 },
    { group: 'Runway', key: 'SLOPE_PCT', label: 'Slope', unit: '%', def: 0, min: -10, max: 10, step: 0.1,
      help: 'Longitudinal gradient, ft per 100 ft. Positive = runway rises away from the approach end.' },

    { group: 'Centerline', key: 'CL_WID', label: 'Stripe width', unit: 'ft', def: 3.0, min: 0.25, max: 20, step: 0.25 },
    { group: 'Centerline', key: 'CL_LEN', label: 'Stripe length', unit: 'ft', def: 120, min: 5, max: 500, step: 1 },
    { group: 'Centerline', key: 'CL_GAP', label: 'Gap', unit: 'ft', def: 80, min: 5, max: 500, step: 1 },
    { group: 'Centerline', key: 'CL_DES_GAP', label: 'Gap after numbers', unit: 'ft', def: 30, min: 0, max: 500, step: 1,
      help: 'From the end of the numbers to the first stripe (same at both ends).' },

    { group: 'Designator (numbers)', key: 'DES_TEXT', label: 'Approach end', type: 'text', def: '36',
      help: 'Digits 0–9 only. Editing either end fills in the other with the reciprocal (±18).' },
    { group: 'Designator (numbers)', key: 'DES_TEXT_FAR', label: 'Opposite end', type: 'text', def: '18',
      help: 'Drawn at the far end, rotated to read from the opposite direction. Leave empty for none.' },
    { group: 'Designator (numbers)', key: 'DES_START', label: 'Start past threshold', unit: 'ft', def: 190, min: 0, max: 2000, step: 1,
      help: 'Threshold to near edge of the numbers (20 + 150 ft threshold bars + 20).' },
    { group: 'Designator (numbers)', key: 'DES_HT', label: 'Digit height', unit: 'ft', def: 60, min: 5, max: 300, step: 1,
      help: 'Measured along the runway.' },
    { group: 'Designator (numbers)', key: 'DES_CHAR_W', label: 'Digit width', unit: 'ft', def: 20, min: 2, max: 100, step: 0.5,
      help: 'Measured across the runway.' },
    { group: 'Designator (numbers)', key: 'DES_SPACING', label: 'Digit gap', unit: 'ft', def: 10, min: 0, max: 100, step: 0.5 },
    { group: 'Designator (numbers)', key: 'DES_STROKE_X', label: 'Vertical stroke width', unit: 'ft', def: 4, min: 0.25, max: 30, step: 0.25,
      help: 'Across the runway.' },
    { group: 'Designator (numbers)', key: 'DES_STROKE_Z', label: 'Horizontal stroke thickness', unit: 'ft', def: 10, min: 0.25, max: 60, step: 0.25,
      help: 'Along the runway. Larger than the vertical width to offset foreshortening.' },

    { group: 'Stripes and markings', key: 'RWY_TYPE', label: 'Runway type', type: 'choice', def: 'NONPRECISION',
      options: [['VISUAL', 'Visual'], ['NONPRECISION', 'Nonprecision'], ['PRECISION', 'Precision']],
      presets: {                    // choosing a type sets these; each can still be changed afterwards
        VISUAL: { THR_MODE: 'OFF', TDZ_MODE: 'OFF', AIMPT_MODE: 'OFF' },
        NONPRECISION: { THR_MODE: 'AUTO', TDZ_MODE: 'OFF', AIMPT_MODE: 'OFF' },
        PRECISION: { THR_MODE: 'AUTO', TDZ_MODE: 'ON', AIMPT_MODE: 'ON' },
      } },
    // threshold stripes: Auto picks the count from runway width (60 ft: 4, 75: 6, 100: 8, 150: 12, 200: 16)
    { group: 'Stripes and markings', key: 'THR_MODE', label: 'Threshold stripes', type: 'choice', def: 'AUTO',
      options: [['OFF', 'Off'], ['AUTO', 'Auto'], ['MANUAL', 'Manual']] },
    { group: 'Stripes and markings', key: 'THR_COUNT', label: 'Stripe count', def: 6, min: 2, max: 40, step: 2, noSlider: true,
      activeIf: P => P.THR_MODE === 'MANUAL' },
    { group: 'Stripes and markings', key: 'THR_START_FT', label: 'Stripe start past threshold', unit: 'ft', def: 20, min: 0, max: 200, step: 1,
      activeIf: P => P.THR_MODE !== 'OFF' },
    { group: 'Stripes and markings', key: 'THR_LEN_FT', label: 'Stripe length', unit: 'ft', def: 150, min: 10, max: 400, step: 1,
      activeIf: P => P.THR_MODE !== 'OFF' },
    { group: 'Stripes and markings', key: 'THR_W_FT', label: 'Stripe width', unit: 'ft', def: 5.75, min: 0.5, max: 20, step: 0.25,
      activeIf: P => P.THR_MODE !== 'OFF' },
    { group: 'Stripes and markings', key: 'THR_GAP_FT', label: 'Stripe gap', unit: 'ft', def: 5.75, min: 0.5, max: 20, step: 0.25,
      activeIf: P => P.THR_MODE !== 'OFF' },
    { group: 'Stripes and markings', key: 'THR_CENTER_GAP_FT', label: 'Center gap', unit: 'ft', def: 11.5, min: 0, max: 40, step: 0.25,
      activeIf: P => P.THR_MODE !== 'OFF' },
    // touchdown zone bars every TDZ_INTERVAL_FT (3, aiming point, 2, 2, 1, 1 per side), and the
    // aiming point's two bars. Lateral sizes scale with runway width (as drawn for 150 ft:
    // 30 ft aiming bars and 6 ft TDZ bars 5 ft apart, inner edges 72 ft apart).
    { group: 'Stripes and markings', key: 'TDZ_MODE', label: 'Touchdown zone', type: 'choice', def: 'OFF',
      options: [['OFF', 'Off'], ['ON', 'On']] },
    { group: 'Stripes and markings', key: 'AIMPT_MODE', label: 'Aiming point', type: 'choice', def: 'ON',
      options: [['OFF', 'Off'], ['ON', 'On']] },
    { group: 'Stripes and markings', key: 'AIMPT_POS_FT', label: 'Aiming point start', unit: 'ft', def: 1000, min: 100, max: 3000, step: 10,
      activeIf: P => P.AIMPT_MODE === 'ON' },
    { group: 'Stripes and markings', key: 'AIMPT_LEN_FT', label: 'Aiming point length', unit: 'ft', def: 150, min: 20, max: 400, step: 1,
      activeIf: P => P.AIMPT_MODE === 'ON' },
    { group: 'Stripes and markings', key: 'TDZ_INTERVAL_FT', label: 'TDZ interval', unit: 'ft', def: 500, min: 100, max: 1000, step: 10,
      activeIf: P => P.TDZ_MODE === 'ON' },
    { group: 'Stripes and markings', key: 'TDZ_LEN_FT', label: 'TDZ bar length', unit: 'ft', def: 75, min: 10, max: 300, step: 1,
      activeIf: P => P.TDZ_MODE === 'ON' },

    { group: 'Visual glidepath aid', key: 'VGSI_TYPE', label: 'Type', type: 'choice', def: 'VASI',
      options: [['OFF', 'Off'], ['PAPI', 'PAPI'], ['VASI', 'VASI']],
      help: '' },
    { group: 'Visual glidepath aid', key: 'VGSI_LIGHTS', label: 'Lights', type: 'choice', def: '2',
      options: [['4', '4 lights'], ['2', '2 lights']], activeIf: P => P.VGSI_TYPE !== 'OFF',
      help: '' },
    { group: 'Visual glidepath aid', key: 'VGSI_GS_DEG', label: 'Glidepath angle', unit: '°', def: 3.0, min: 0.5, max: 10,
      step: 0.01, noSlider: true, activeIf: P => P.VGSI_TYPE !== 'OFF' },
    { group: 'Visual glidepath aid', key: 'VGSI_SIDE', label: 'Side', type: 'choice', def: 'L',
      options: [['L', 'Left'], ['R', 'Right']], activeIf: P => P.VGSI_TYPE !== 'OFF' },
    { group: 'Visual glidepath aid', key: 'VGSI_POS_FT', label: 'Distance past threshold', unit: 'ft', def: 1000, min: 0, max: 5000,
      step: 10, activeIf: P => P.VGSI_TYPE !== 'OFF', help: '' },
    { group: 'Visual glidepath aid', key: 'VGSI_EDGE_FT', label: 'Offset from runway edge', unit: 'ft', def: 50, min: 0, max: 500,
      step: 1, activeIf: P => P.VGSI_TYPE !== 'OFF', help: '' },
    { group: 'Visual glidepath aid', key: 'VGSI_SPACING_FT', label: 'Unit spacing', unit: 'ft', def: 30, min: 5, max: 100,
      step: 1, activeIf: P => P.VGSI_TYPE !== 'OFF', help: '' },
    { group: 'Visual glidepath aid', key: 'VASI_BAR_SEP_FT', label: 'VASI bar separation', unit: 'ft', def: 700, min: 100, max: 2000,
      step: 10, activeIf: P => P.VGSI_TYPE === 'VASI' },
    { group: 'Visual glidepath aid', key: 'VGSI_LIGHT_FT', label: 'Light size', unit: 'ft', def: 4, min: 0.1, max: 20,
      step: 0.1, activeIf: P => P.VGSI_TYPE !== 'OFF', help: 'Apparent diameter of each light, drawn to scale.' },
    { group: 'Visual glidepath aid', key: 'VGSI_MIN_PX', label: 'Minimum drawn size', unit: 'px', def: 2, min: 0, max: 20,
      step: 0.5, activeIf: P => P.VGSI_TYPE !== 'OFF', help: 'Lights smaller than this are drawn at this diameter so they stay visible.' },

    { group: 'Glyph shape', key: 'BOWL', label: '5/6/9 bowl height', unit: 'box', def: 0.55, min: 0.1, max: 0.9, step: 0.01 },
    { group: 'Glyph shape', key: 'ASC_LEAN', label: '6/9 ascender lean', unit: 'box', def: 0.6, min: 0, max: 1, step: 0.01 },
    { group: 'Glyph shape', key: 'HOOK', label: '2/3/5 hook length', unit: 'box', def: 0.10, min: 0, max: 0.45, step: 0.01 },

    { group: 'Horizon', key: 'EARTH_R_FT', label: 'Earth radius', unit: 'ft', def: 20902231, min: 1e6, max: 1e9, step: 1000, log: true,
      help: 'Used for horizon dip = sqrt(2h/R). No refraction.' },

    { group: 'Top-down view', key: 'PLAN_SCALE', label: 'Scale', unit: 'px/ft', def: 0.2, min: 0.01, max: 5, step: 0.01, log: true },
    { group: 'Top-down view', key: 'PLAN_MARGIN', label: 'Margin', unit: 'px', def: 60, min: 0, max: 400, step: 1 },

    { group: 'Glyph sheet', key: 'GLYPH_SCALE', label: 'Scale', unit: 'px/ft', def: 6, min: 0.5, max: 40, step: 0.5, log: true },

    { group: 'Colors', key: 'COLOR_MODE', label: 'Color preset', type: 'choice', def: 'DAY',
      options: [['DAY', 'Day'], ['NIGHT', 'Night']],
      presets: {                    // sets sky, ground and markings; Night also switches scale and caption text to light
        DAY: { COL_SKY: '#cfe3f3', COL_GROUND: '#b9c79a', COL_MARKING: '#fff' },
        NIGHT: { COL_SKY: '#2a1b3d', COL_GROUND: '#000000', COL_MARKING: '#888888' },
      } },
    { group: 'Colors', key: 'COL_SKY', label: 'Sky', type: 'color', def: '#cfe3f3' },
    { group: 'Colors', key: 'COL_GROUND', label: 'Ground', type: 'color', def: '#b9c79a' },
    { group: 'Colors', key: 'COL_RUNWAY', label: 'Runway', type: 'color', def: '#4a4a4a' },
    { group: 'Colors', key: 'COL_MARKING', label: 'Markings', type: 'color', def: '#fff' },

    { group: 'Image', key: 'W', label: 'Width', unit: 'px', def: 1600, min: 200, max: 6000, step: 10 },
    { group: 'Image', key: 'Hpx', label: 'Height', unit: 'px', def: 900, min: 200, max: 6000, step: 10 },
    { group: 'Image', key: 'SHOW_SCALES', label: 'Show pitch/azimuth ticks', type: 'bool', def: false },
    { group: 'Image', key: 'SHOW_VALUES', label: 'Show parameter values on image', type: 'bool', def: false,
      help: 'Caption, eye-level line, visible-horizon label and camera-pitch marker.' },
  ];

  const DEFAULTS = Object.fromEntries(PARAMS.map(p => [p.key, p.def]));
  const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

  /** Coerce a partial param object into a complete, valid one (clamped, typed). */
  function normalize(input) {
    const out = {};
    for (const p of PARAMS) {
      let v = input && Object.prototype.hasOwnProperty.call(input, p.key) ? input[p.key] : p.def;
      if (p.type === 'text') v = String(v);
      else if (p.type === 'choice') v = p.options.some(([o]) => o === v) ? v : p.def;
      else if (p.type === 'color') v = COLOR_RE.test(String(v)) ? String(v) : p.def;
      else if (p.type === 'bool') v = typeof v === 'boolean' ? v
        : /^(1|true|on|yes)$/i.test(String(v)) ? true : /^(0|false|off|no)$/i.test(String(v)) ? false : p.def;
      else {
        v = Number(v);
        if (!Number.isFinite(v)) v = p.def;
        v = Math.min(p.max, Math.max(p.min, v));
      }
      out[p.key] = v;
    }
    if (!(input && Object.prototype.hasOwnProperty.call(input, 'DES_TEXT_FAR')))
      out.DES_TEXT_FAR = reciprocal(out.DES_TEXT) ?? '';
    return out;
  }

  /** Opposite-end designator: heading/10 ± 18, wrapped to 1..36. Keeps a leading zero. */
  function reciprocal(t) {
    t = String(t);
    if (!/^\d+$/.test(t) || +t < 1 || +t > 36) return null;
    const r = (+t + 17) % 36 + 1;
    return t.startsWith('0') ? String(r).padStart(2, '0') : String(r);
  }

  // ------------------------------------------------- python-compatible formatting
  const fx = (x, d) => x.toFixed(d);                                   // {:.df}
  function comma(x, d) {                                               // {:,.df}
    const s = Math.abs(x).toFixed(d);
    const [i, f] = s.split('.');
    const neg = x < 0 || Object.is(x, -0);
    return (neg ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f !== undefined ? '.' + f : '');
  }
  const signed = (x, d) => ((x < 0 || Object.is(x, -0)) ? '-' : '+') + Math.abs(x).toFixed(d);  // {:+.df}
  function pyG(x, p = 6) {                                             // {:g} / {:.pg}
    if (!Number.isFinite(x)) return String(x);
    if (x === 0) return '0';
    const [m, e] = x.toExponential(p - 1).split('e');
    const ex = Number(e);
    if (ex < -4 || ex >= p) {
      return m.replace(/\.?0+$/, '') + 'e' + (ex < 0 ? '-' : '+') + String(Math.abs(ex)).padStart(2, '0');
    }
    let s = x.toFixed(Math.max(0, p - 1 - ex));
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s;
  }
  const pyFloat = x => (Number.isInteger(x) && Math.abs(x) < 1e16 ? x.toFixed(1) : String(x)); // {x} for a float
  const ptsStr = (pts, d = 3) => pts.map(([x, y]) => `${fx(x, d)},${fx(y, d)}`).join(' ');
  const pathD = polys => polys.map(pts => 'M' + pts.map(([x, y]) => `${fx(x, 3)},${fx(y, 3)}`).join(' L') + 'Z').join(' ');

  // ------------------------------------------------------------------- typeface
  // Block style: straight strokes, square corners. Skeletons in a unit box (u right,
  // v up = away from the viewer); each glyph is a list of polylines.
  const _rect = (v0, v1) => [[0, v0], [1, v0], [1, v1], [0, v1], [0, v0]];

  function glyphTable(P) {
    const { BOWL, ASC_LEAN, HOOK } = P;
    const G = {
      '0': [_rect(0, 1)],
      '1': [[[0.3, 0.88], [0.6, 1], [0.6, 0]]],
      '2': [[[0, 1 - HOOK], [0, 1], [1, 1], [1, 0.6], [0, 0.15], [0, 0], [1, 0]]],
      '3': [[[0, 1 - HOOK], [0, 1], [1, 1], [1, 0], [0, 0], [0, HOOK]], [[0.3, 0.5], [1, 0.5]]],
      '4': [[[0.75, 0], [0.75, 1], [0, 0.32], [1, 0.32]]],
      '5': [[[1, 1], [0, 1], [0, BOWL], [1, BOWL], [1, 0], [0, 0], [0, HOOK]]],
      '6': [_rect(0, BOWL), [[0, BOWL], [ASC_LEAN, 1]]],
      '7': [[[0, 1], [1, 1], [0.35, 0]]],
      '8': [_rect(0, 1), [[0, 0.5], [1, 0.5]]],
    };
    G['9'] = G['6'].map(s => s.map(([u, v]) => [1 - u, 1 - v]));
    return G;
  }

  function hull(points) {                      // convex hull, CCW (monotone chain)
    const seen = new Map();
    for (const p of points) seen.set(`${p[0]},${p[1]}`, p);
    const pts = [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
      hi.push(p);
    }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }

  /**
   * Filled outline polygons for one glyph in ground feet, box w x h, origin bottom-left.
   * Skeleton swept with a rectangular pen (strokeX across, strokeZ along the runway); each
   * segment's sweep is the convex hull of the pen at both ends (exact Minkowski sum). All
   * polygons are CCW, so their nonzero-fill union is exact. Returns null for unknown chars.
   */
  function glyphOutlines(G, ch, w, h, strokeX, strokeZ) {
    if (!Object.prototype.hasOwnProperty.call(G, ch)) return null;
    const ex = strokeX / 2, ez = strokeZ / 2;
    const sk = ([u, v]) => [ex + u * (w - 2 * ex), ez + v * (h - 2 * ez)];
    const pen = [[-ex, -ez], [ex, -ez], [ex, ez], [-ex, ez]];
    const polys = [];
    for (const stroke of G[ch]) {
      const pts = stroke.map(sk);
      for (let i = 0; i + 1 < pts.length; i++) {
        const cand = [];
        for (const c of [pts[i], pts[i + 1]]) for (const [dx, dz] of pen) cand.push([c[0] + dx, c[1] + dz]);
        polys.push(hull(cand));
      }
    }
    return polys;
  }

  // ---------------------------------------------------------- approach geometry
  // Runway surface: elevation (ft, re: threshold) = SLOPE_PCT/100 × distance past threshold.
  // TDZE = highest surface point in the first 3,000 ft. Eye height H is above TDZE.
  // The glidepath passes through the aim point on the surface, so with k = elev(aim) − TDZE:
  //   H = (along + AIM_FT) * tan(glidepath) + k.   SOLVE_FOR names the one derived.
  const BY_KEY = Object.fromEntries(PARAMS.map(p => [p.key, p]));
  const TDZ_FT = 3000;
  function surface(P) {
    const s = P.SLOPE_PCT / 100;
    const tdze = Math.max(0, s * Math.min(TDZ_FT, P.RWY_LEN));
    return { s, tdze, k: s * P.AIM_FT - tdze };
  }
  function resolveApproach(P, warnings) {
    const { k } = surface(P);
    let H = P.H_FT, gs = P.GS_DEG, along = P.ALONG_FT, d_aim;
    const above = () => {          // eye height above the aim point; must be positive
      if (H - k > 0) return H - k;
      warnings.push('Eye is not above the aim point; height raised to 1 ft above it.');
      H = k + 1; return 1;
    };
    if (P.SOLVE_FOR === 'ALONG_FT') {
      d_aim = above() / Math.tan(rad(gs));
      along = d_aim - P.AIM_FT;
    } else {
      d_aim = along + P.AIM_FT;
      if (d_aim < 1) {
        warnings.push('Distance to threshold puts the eye at or past the aim point; moved to 1 ft before it.');
        d_aim = 1; along = d_aim - P.AIM_FT;
      }
      if (P.SOLVE_FOR === 'H_FT') H = d_aim * Math.tan(rad(gs)) + k;
      else gs = deg(Math.atan2(above(), d_aim));
    }
    const key = P.SOLVE_FOR, lim = BY_KEY[key];
    const v = { H_FT: H, GS_DEG: gs, ALONG_FT: along }[key];
    if (v < lim.min || v > lim.max) {
      const c = Math.min(lim.max, Math.max(lim.min, v));
      warnings.push(`Derived ${lim.label.toLowerCase()} (${pyG(v, 5)}${lim.unit === '°' ? '°' : ' ' + lim.unit}) is outside ${lim.min}–${lim.max}; clamped.`);
      if (key === 'H_FT') { H = c; gs = deg(Math.atan2(above(), d_aim)); }
      else if (key === 'GS_DEG') { gs = c; d_aim = above() / Math.tan(rad(gs)); along = d_aim - P.AIM_FT; }
      else { along = c; d_aim = along + P.AIM_FT; gs = deg(Math.atan2(above(), d_aim)); }
    }
    return { H, gs, along, d_aim };
  }

  // ------------------------------------------------ visual glidepath indicator
  // Light units sit on the ground beside the runway. Each has a setting angle: it shows white
  // when the eye is above that angle (measured from the light to the eye) and red when below.
  const MIN = 1 / 60;   // one minute of arc, deg
  function buildVgsi(P, d_thr, hw, eye, elev, warnings) {
    if (P.VGSI_TYPE === 'OFF') return null;
    const n = Number(P.VGSI_LIGHTS), gs = P.VGSI_GS_DEG;
    const side = P.VGSI_SIDE === 'R' ? 1 : -1;
    const xAt = i => side * (hw + P.VGSI_EDGE_FT + i * P.VGSI_SPACING_FT);   // i = 0 nearest the runway
    const z0 = d_thr + P.VGSI_POS_FT;
    const units = [];
    if (P.VGSI_TYPE === 'PAPI') {
      const offs = n === 4 ? [30, 10, -10, -30] : [15, -15];               // inner -> outer, minutes
      offs.forEach((m, i) => units.push({ x: xAt(i), z: z0, set: gs + m * MIN, bar: null }));
    } else {
      const per = n === 4 ? 2 : 1;
      for (const [bar, m, z] of [['near', -15, z0 - P.VASI_BAR_SEP_FT / 2], ['far', 15, z0 + P.VASI_BAR_SEP_FT / 2]])
        for (let i = 0; i < per; i++) units.push({ x: xAt(i), z, set: gs + m * MIN, bar });
    }
    for (const u of units) {
      u.y = elev(u.z);
      // Elevation in the vertical plane along the runway (the unit's aiming axis): the beam's
      // red/white edge is horizontal, so the transition is a tilted plane and lateral offset
      // does not change it. (Using slant ground distance would read low off to the side.)
      u.eyeDeg = deg(Math.atan2(eye[1] - u.y, u.z - eye[2]));
      u.white = u.eyeDeg > u.set;
      if (u.z <= eye[2]) warnings.push('The eye is past the visual glidepath lights.');
    }
    return { type: P.VGSI_TYPE, n, gs, units };
  }
  const RED = '#ff2a1f', WHITE = '#ffffff';

  // -------------------------------------------------------------------- scene
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const NEAR_FT = 0.01;   // near clip plane (camera z), ft

  /** Compute all geometry for a (partial) parameter set. */
  function compute(input) {
    const P = normalize(input);
    const warnings = [];

    const ap = resolveApproach(P, warnings);
    P.H_FT = ap.H; P.GS_DEG = ap.gs; P.ALONG_FT = ap.along;   // P now holds the consistent triple
    const pitch = rad(-P.CAM_PITCH_DEG);         // depression of line of sight (positive = down)
    const yaw = rad(P.CAM_YAW_DEG);
    const W = P.W, Hpx = P.Hpx;
    const f = (W / 2) / Math.tan(rad(P.HFOV_DEG) / 2);
    const cx = W / 2, cy = Hpx / 2;

    const d_aim = ap.d_aim;
    const d_thr = d_aim - P.AIM_FT;
    const d_end = d_thr + P.RWY_LEN;

    // yaw about world vertical, then pitch about the camera's right axis; no roll
    const hdg = [Math.sin(yaw), 0, Math.cos(yaw)];
    const rgt = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const fwd = [hdg[0] * Math.cos(pitch), -Math.sin(pitch), hdg[2] * Math.cos(pitch)];
    const up = [hdg[0] * Math.sin(pitch), Math.cos(pitch), hdg[2] * Math.sin(pitch)];
    const surf = surface(P);
    const elev = z => surf.s * (z - d_thr);                  // runway surface elevation at z
    const eye = [P.LAT_OFFSET_FT, surf.tdze + P.H_FT, 0];      // threshold elevation = 0

    const cam = p => {
      const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
      return [dot(v, rgt), dot(v, up), dot(v, fwd)];
    };
    const proj = p => { const [x, y, z] = cam(p); return [cx + f * x / z, cy - f * y / z]; };

    const hw = P.RWY_WID / 2;
    const corners = [[-hw, elev(d_thr), d_thr], [hw, elev(d_thr), d_thr], [hw, elev(d_end), d_end], [-hw, elev(d_end), d_end]];
    const aim = [0, elev(d_aim), d_aim];

    // horizon: geometric (eye level) and visible (with dip, no refraction)
    const dip = deg(Math.sqrt(2 * P.H_FT / P.EARTH_R_FT));
    const y_eye_level = cy - f * Math.tan(pitch);
    const y_vis_hor = cy - f * Math.tan(pitch - rad(dip));

    // caption numbers
    const sub = (p, q) => {
      const u = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
      const v = [q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]];
      const c = dot(u, v) / (Math.hypot(...u) * Math.hypot(...v));
      return deg(Math.acos(Math.max(-1, Math.min(1, c))));
    };
    const depression = p => deg(Math.atan2(eye[1] - p[1], Math.hypot(p[0] - eye[0], p[2] - eye[2])));
    const w_thr = sub(corners[0], corners[1]);
    const w_end = sub(corners[3], corners[2]);
    const dep_thr = depression([0, elev(d_thr), d_thr]);
    const dep_end = depression([0, elev(d_end), d_end]);
    const view_D_over_W = 1 / (2 * Math.tan(rad(P.HFOV_DEG) / 2));

    // designator glyphs on the ground
    const G = glyphTable(P);
    const known = ch => Object.prototype.hasOwnProperty.call(G, ch);
    const bad = [...P.DES_TEXT + P.DES_TEXT_FAR].filter(ch => !known(ch));
    if (bad.length) warnings.push(`Designator: ignoring characters not in the built-in typeface (0–9): ${[...new Set(bad)].join(' ')}`);
    // layout in (x, ft past the threshold the text faces); the far end is the same layout
    // rotated 180° about the runway midpoint, so it reads from the opposite direction
    const layout = raw => {
      const text = [...raw].filter(known).join('');
      const total = text.length * P.DES_CHAR_W + (text.length - 1) * P.DES_SPACING;
      const polys = [];
      [...text].forEach((ch, i) => {
        const x0 = -total / 2 + i * (P.DES_CHAR_W + P.DES_SPACING);
        for (const poly of glyphOutlines(G, ch, P.DES_CHAR_W, P.DES_HT, P.DES_STROKE_X, P.DES_STROKE_Z))
          polys.push(poly.map(([u, v]) => [x0 + u, v]));
      });
      return { total, polys };
    };
    const near = layout(P.DES_TEXT), far = layout(P.DES_TEXT_FAR);
    const des_total_w = Math.max(near.total, far.total);
    const des_polys = near.polys.map(poly => poly.map(([x, v]) => [x, d_thr + P.DES_START + v]))
      .concat(far.polys.map(poly => poly.map(([x, v]) => [-x, d_end - P.DES_START - v])));
    if (des_total_w > P.RWY_WID) warnings.push(`Designator is ${comma(des_total_w, 1)} ft wide, wider than the runway.`);
    if (2 * P.DES_STROKE_X > P.DES_CHAR_W || 2 * P.DES_STROKE_Z > P.DES_HT)
      warnings.push('Designator strokes are thicker than half the digit size; glyphs will fill in.');

    // Paint markings as ground rectangles (x0..x1 across, z0..z1 ft past the threshold), each
    // mirrored about the centerline and repeated at the far end rotated 180°.
    const thr_stripes = [];
    const mark = (x0, x1, z0, z1) => {
      for (const [a, b] of [[x0, x1], [-x1, -x0]]) {
        thr_stripes.push([[a, d_thr + z0], [b, d_thr + z0], [b, d_thr + z1], [a, d_thr + z1]]);
        thr_stripes.push([[-a, d_end - z0], [-b, d_end - z0], [-b, d_end - z1], [-a, d_end - z1]]);
      }
    };
    // threshold stripes: n/2 either side of the centerline
    let thr_n = 0;
    if (P.THR_MODE !== 'OFF') {
      const byWidth = [[200, 16], [150, 12], [100, 8], [75, 6], [60, 4]];   // largest that fits
      thr_n = P.THR_MODE === 'MANUAL' ? 2 * Math.round(P.THR_COUNT / 2)
        : (byWidth.find(([w]) => P.RWY_WID >= w) || [0, 4])[1];
      const half = thr_n / 2, pitchW = P.THR_W_FT + P.THR_GAP_FT;
      const span = P.THR_CENTER_GAP_FT + 2 * (half * P.THR_W_FT + (half - 1) * P.THR_GAP_FT);
      if (span > P.RWY_WID) warnings.push(`Threshold stripes span ${comma(span, 1)} ft, wider than the runway.`);
      for (let i = 0; i < half; i++) {
        const xi = P.THR_CENTER_GAP_FT / 2 + i * pitchW;           // inner edge, right of centerline
        mark(xi, xi + P.THR_W_FT, P.THR_START_FT, P.THR_START_FT + P.THR_LEN_FT);
      }
    }
    // aiming point and touchdown zone; only where they end before mid-runway (no overlap)
    const kw = P.RWY_WID / 150, inner = 36 * kw;                   // lateral scale, inner edge
    const fits = z1 => z1 <= P.RWY_LEN / 2;
    if (P.AIMPT_MODE === 'ON' && fits(P.AIMPT_POS_FT + P.AIMPT_LEN_FT))
      mark(inner, inner + 30 * kw, P.AIMPT_POS_FT, P.AIMPT_POS_FT + P.AIMPT_LEN_FT);
    if (P.TDZ_MODE === 'ON') {
      const bars = [3, 2, 2, 2, 1, 1];                           // at 1, 2, ... × interval
      bars.forEach((n, i) => {
        const z0 = (i + 1) * P.TDZ_INTERVAL_FT, z1 = z0 + P.TDZ_LEN_FT;
        const aimSlot = P.AIMPT_MODE === 'ON' && z0 < P.AIMPT_POS_FT + P.AIMPT_LEN_FT && z1 > P.AIMPT_POS_FT;
        if (aimSlot || !fits(z1)) return;
        for (let j = 0; j < n; j++) { const x = inner + j * 11 * kw; mark(x, x + 6 * kw, z0, z1); }
      });
    }

    // centerline stripes between the designator zones at each end, centred in that span
    const cw = P.CL_WID / 2;
    const cl_zone = P.DES_START + P.DES_HT + P.CL_DES_GAP;
    const cl_span = P.RWY_LEN - 2 * cl_zone;
    const n_cl = Math.max(0, Math.floor((cl_span + P.CL_GAP) / (P.CL_LEN + P.CL_GAP)));
    const cl_first = d_thr + cl_zone + (cl_span - (n_cl * P.CL_LEN + (n_cl - 1) * P.CL_GAP)) / 2;
    const cl_stripes = [];
    for (let i = 0; i < n_cl; i++) {
      const z0 = cl_first + i * (P.CL_LEN + P.CL_GAP);
      cl_stripes.push([z0, z0 + P.CL_LEN]);
    }
    if (cl_span <= 0) warnings.push('Runway is too short for numbers at both ends plus a centerline.');
    if (d_thr <= 0) warnings.push('The eye is past the threshold; geometry behind the camera is clipped.');
    const vgsi = buildVgsi(P, d_thr, hw, eye, elev, warnings);
    for (let i = warnings.length - 1; i > 0; i--) if (warnings.indexOf(warnings[i]) < i) warnings.splice(i, 1);

    // Perspective projection of a ground polygon: to camera space, clip at the near plane,
    // then project. With every vertex in front of the camera this is a plain projection.
    const projPoly = pts3 => {
      const c = pts3.map(cam), out = [];
      for (let i = 0; i < c.length; i++) {
        const Pp = c[(i + c.length - 1) % c.length], Q = c[i];
        const pin = Pp[2] >= NEAR_FT, qin = Q[2] >= NEAR_FT;
        if (pin !== qin) {
          const t = (NEAR_FT - Pp[2]) / (Q[2] - Pp[2]);
          out.push([Pp[0] + t * (Q[0] - Pp[0]), Pp[1] + t * (Q[1] - Pp[1]), NEAR_FT]);
        }
        if (qin) out.push(Q);
      }
      return out.map(([x, y, z]) => [cx + f * x / z, cy - f * y / z]);
    };
    // A light as a projected disc: [x, y, r] (r = true size, at least the minimum), or null if behind.
    const projLight = u => {
      const [x, y, z] = cam([u.x, u.y, u.z]);
      if (z < NEAR_FT) return null;
      return [cx + f * x / z, cy - f * y / z, Math.max(P.VGSI_MIN_PX / 2, f * (P.VGSI_LIGHT_FT / 2) / z)];
    };

    return {
      P, warnings, f, cx, cy, W, Hpx, pitch, yaw, eye, d_aim, d_thr, d_end, hw, corners, aim,
      dip, y_eye_level, y_vis_hor, w_thr, w_end, dep_thr, dep_end, view_D_over_W,
      G, des_polys, des_total_w, cw, cl_stripes, n_cl, cam, proj, projPoly, vgsi, projLight, elev, surf,
      thr_stripes, thr_n,
    };
  }

  // Ground features (runway, centerline, designator, VGSI lights) through a polygon projector
  // and a light projector (unit -> [x, y, r] or null).
  function runwaySvg(S, projPoly, projLight) {
    const P = S.P;
    const out = [];
    const rw = projPoly(S.corners);
    if (rw.length >= 3) out.push(`<polygon points="${ptsStr(rw)}" fill="${P.COL_RUNWAY}"/>`);
    for (const st of S.thr_stripes) {
      const q = projPoly(st.map(([x, z]) => [x, S.elev(z), z]));
      if (q.length >= 3) out.push(`<polygon points="${ptsStr(q)}" fill="${P.COL_MARKING}"/>`);
    }
    for (const [z0, z1] of S.cl_stripes) {
      const e0 = S.elev(z0), e1 = S.elev(z1);
      const q = projPoly([[-S.cw, e0, z0], [S.cw, e0, z0], [S.cw, e1, z1], [-S.cw, e1, z1]]);
      if (q.length >= 3) out.push(`<polygon points="${ptsStr(q)}" fill="${P.COL_MARKING}"/>`);
    }
    const polys = S.des_polys.map(poly => projPoly(poly.map(([x, z]) => [x, S.elev(z), z]))).filter(p => p.length >= 3);
    out.push(`<path d="${pathD(polys)}" fill="${P.COL_MARKING}" fill-rule="nonzero"/>`);
    if (S.vgsi) {
      const dots = S.vgsi.units.map(u => {
        const c = projLight(u);
        return c && `<circle cx="${fx(c[0], 3)}" cy="${fx(c[1], 3)}" r="${fx(c[2], 3)}" fill="${u.white ? WHITE : RED}"/>`;
      }).filter(Boolean);
      out.push(`<g class="vgsi">${dots.join('')}</g>`);
    }
    return out.join('\n');
  }

  function captionLines(S) {
    const P = S.P;
    const lat = P.LAT_OFFSET_FT === 0 ? 'on centerline'
      : `${comma(Math.abs(P.LAT_OFFSET_FT), 0)}′ ${P.LAT_OFFSET_FT > 0 ? 'right' : 'left'} of centerline`;
    return [
      `${comma(P.RWY_LEN, 0)}′ × ${fx(P.RWY_WID, 0)}′ runway${P.SLOPE_PCT ? ` (slope ${signed(P.SLOPE_PCT, 1)}%)` : ''} · eye ${comma(P.H_FT, 0)}′ above ${P.SLOPE_PCT ? 'TDZE' : 'runway'}, ${lat}, on a ${fx(P.GS_DEG, 1)}° glidepath ` +
      `(${fx(S.d_aim / 6076.12, 2)} NM from aim point, aim point ${comma(P.AIM_FT, 0)}′ past threshold) · camera pitch ${signed(P.CAM_PITCH_DEG, 1)}°, yaw ${signed(P.CAM_YAW_DEG, 1)}° re: horizontal / centerline`,
      `Threshold: ${fx(S.dep_thr, 2)}° below horizon, ${fx(S.w_thr, 3)}° wide · far end: ${fx(S.dep_end, 2)}° below, ${fx(S.w_end, 3)}° wide · ` +
      `runway spans ${fx(S.dep_thr - S.dep_end, 2)}° vertically`,
      `Rectilinear projection, ${fx(P.HFOV_DEG, 0)}° horizontal FOV. View at ${fx(S.view_D_over_W, 3)}× image width ` +
      `(e.g. 1 m wide → ${fx(S.view_D_over_W, 2)} m away) for true angular size.`,
    ].concat(S.vgsi ? [vgsiCaption(S)] : []);
  }

  function vgsiCaption(S) {
    const V = S.vgsi, P = S.P;
    const col = u => (u.white ? 'white' : 'red');
    const where = `${P.VGSI_SIDE === 'R' ? 'right' : 'left'} side, ${comma(P.VGSI_POS_FT, 0)}′ past threshold`;
    let seen;
    if (V.type === 'PAPI') {
      const lr = [...V.units].sort((a, b) => a.x - b.x);                   // left to right as seen
      seen = lr.map(col).join(' ') + ' (left to right)';
    } else {
      const near = V.units.filter(u => u.bar === 'near'), far = V.units.filter(u => u.bar === 'far');
      seen = `far bar ${col(far[0])} over near bar ${col(near[0])}`;
    }
    const mid = V.units.reduce((a, u) => a + u.eyeDeg, 0) / V.units.length;
    return `${V.type}, ${V.n} lights, ${fx(V.gs, 2)}° glidepath, ${where}: ${seen} · eye ${fx(mid, 2)}° above the lights`;
  }

  // Scale, label and caption colors: dark on the day palette, light at night.
  const inkFor = P => (P.COLOR_MODE === 'NIGHT'
    ? { main: '#d9d4e8', cap: '#efecf7', eye: '#b8a6e6', vis: '#b8a6e6' }
    : { main: '#222', cap: '#111', eye: '#355', vis: '#354' });

  // ------------------------------------------------------- perspective view
  function renderPerspective(S) {
    const ink = inkFor(S.P);
    const P = S.P, W = S.W, Hpx = S.Hpx, f = S.f, cx = S.cx, cy = S.cy;
    const o = [];
    const A = s => o.push(s);
    A(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hpx}" width="${W}" height="${Hpx}" ` +
      `font-family="Helvetica, Arial, sans-serif">`);
    const yg = Math.min(Hpx, Math.max(0, S.y_vis_hor));
    A(`<rect width="${W}" height="${Hpx}" fill="${P.COL_SKY}"/>`);
    A(`<rect y="${fx(yg, 2)}" width="${W}" height="${fx(Hpx - yg, 2)}" fill="${P.COL_GROUND}"/>`);
    // descriptive overlays (SHOW_VALUES); class="advanced" also hides them in the app unless advanced options are on
    if (P.SHOW_VALUES) {
      A('<g class="advanced">');
      A(`<line x1="0" x2="${W}" y1="${fx(S.y_eye_level, 2)}" y2="${fx(S.y_eye_level, 2)}" stroke="${ink.eye}" ` +
        `stroke-dasharray="6 5" stroke-width="1"/>`);
      A(`<text x="${W - 12}" y="${fx(S.y_eye_level - 6, 1)}" text-anchor="end" font-size="13" fill="${ink.eye}">` +
        `eye level (0°)</text>`);
      A(`<text x="${W - 12}" y="${fx(S.y_vis_hor + 17, 1)}" text-anchor="end" font-size="13" fill="${ink.vis}">` +
        `visible horizon (dip ${fx(S.dip, 2)}°)</text>`);
      A('</g>');
    }

    // pitch scale (left): angle re: line of sight, exact gnomonic spacing f*tan(e)
    if (P.SHOW_SCALES) {
      const halfV = deg(Math.atan((Hpx / 2) / f));
      const E = Math.min(89, Math.max(25, Math.ceil(halfV) + 1));
      for (let e = -E; e < E; e++) {
        const y = cy - f * Math.tan(rad(e));
        if (y >= 10 && y <= Hpx - 100) {
          const L = e % 5 === 0 ? 16 : 8;
          A(`<line x1="0" x2="${L}" y1="${fx(y, 2)}" y2="${fx(y, 2)}" stroke="${ink.main}" stroke-width="1"/>`);
          if (e % 5 === 0) A(`<text x="20" y="${fx(y + 4, 1)}" font-size="12" fill="${ink.main}">${Math.abs(e)}°</text>`);
        }
    }
    }
    if (P.SHOW_VALUES) {
      A('<g class="advanced">');
      A(`<line x1="0" x2="16" y1="${fx(S.y_eye_level, 2)}" y2="${fx(S.y_eye_level, 2)}" stroke="${ink.eye}" stroke-width="2"/>`);
      A(`<text x="58" y="${fx(S.y_eye_level - 6, 1)}" font-size="12" font-weight="bold" fill="${ink.eye}">` +
        `${signed(P.CAM_PITCH_DEG, 1)}° (camera pitch)</text>`);
      A('</g>');
    }

    // azimuth scale (bottom)
    if (P.SHOW_SCALES) {
      const K = Math.ceil(P.HFOV_DEG / 2);
      for (let k = -K; k <= K; k++) {
        const x = cx + f * Math.tan(rad(k));
        if (x < -1e-9 || x > W + 1e-9) continue;
        const L = k % 10 === 0 ? 16 : 8;
        A(`<line x1="${fx(x, 2)}" x2="${fx(x, 2)}" y1="${Hpx}" y2="${Hpx - L}" stroke="${ink.main}" stroke-width="1"/>`);
        if (k % 10 === 0 && Math.abs(k) < P.HFOV_DEG / 2)
          A(`<text x="${fx(x, 1)}" y="${Hpx - 22}" font-size="12" text-anchor="middle" fill="${ink.main}">${k}°</text>`);
    }
    A(`<text x="20" y="22" font-size="11" fill="${ink.main}">pitch</text>`);
    A(`<text x="${pyFloat(cx)}" y="${Hpx - 38}" font-size="11" text-anchor="middle" fill="${ink.main}">azimuth</text>`);
    }

    A(runwaySvg(S, S.projPoly, S.projLight));

    if (P.SHOW_VALUES) {
      A('<g class="advanced">');
      captionLines(S).forEach((t, i) =>
        A(`<text x="60" y="${Hpx - 110 + i * 18}" font-size="13" fill="${ink.cap}">${t}</text>`));
      A('</g>');
    }
    A('</svg>');
    return o.join('\n');
  }

  // ------------------------------------------------- top-down (orthographic) view
  function renderPlan(S) {
    const ink = inkFor(S.P);
    const P = S.P, s_p = P.PLAN_SCALE;
    const PW = 2 * P.PLAN_MARGIN + P.RWY_WID * s_p + 200;
    const PH = 2 * P.PLAN_MARGIN + P.RWY_LEN * s_p + 40;
    const p_cx = P.PLAN_MARGIN + P.RWY_WID * s_p / 2;
    const p_thr_y = P.PLAN_MARGIN + P.RWY_LEN * s_p;
    const plan = p => [p_cx + p[0] * s_p, p_thr_y - (p[2] - S.d_thr) * s_p];

    const o = [];
    const A = s => o.push(s);
    A(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fx(PW, 2)} ${fx(PH, 2)}" width="${fx(PW, 2)}" ` +
      `height="${fx(PH, 2)}" font-family="Helvetica, Arial, sans-serif">`);
    A(`<rect width="${fx(PW, 2)}" height="${fx(PH, 2)}" fill="${P.COL_GROUND}"/>`);
    A(runwaySvg(S, pts => pts.map(plan),
      u => [...plan([u.x, 0, u.z]), Math.max(P.VGSI_MIN_PX / 2, P.VGSI_LIGHT_FT / 2 * s_p)]));

    const lx = p_cx + S.hw * s_p + 12;
    for (const [label, z] of [['threshold', S.d_thr], [`aim point (${comma(P.AIM_FT, 0)}′)`, S.d_aim], ['far end', S.d_end]]) {
      const y = plan([0, 0, z])[1];
      A(`<line x1="${fx(lx - 8, 2)}" x2="${fx(lx - 2, 2)}" y1="${fx(y, 2)}" y2="${fx(y, 2)}" stroke="${ink.main}" stroke-width="1"/>`);
      A(`<text x="${fx(lx + 2, 2)}" y="${fx(y + 4, 2)}" font-size="12" fill="${ink.main}">${label}</text>`);
    }

    const sb_x = lx + 110, sb_y = P.PLAN_MARGIN;
    A(`<line x1="${fx(sb_x, 2)}" x2="${fx(sb_x, 2)}" y1="${fx(sb_y, 2)}" y2="${fx(sb_y + 1000 * s_p, 2)}" stroke="${ink.main}" stroke-width="1.5"/>`);
    for (const k of [0, 1000]) {               // end ticks only
      const y = sb_y + k * s_p;
      A(`<line x1="${fx(sb_x - 4, 2)}" x2="${fx(sb_x + 4, 2)}" y1="${fx(y, 2)}" y2="${fx(y, 2)}" stroke="${ink.main}" stroke-width="1"/>`);
    }
    A(`<text x="${fx(sb_x + 8, 2)}" y="${fx(sb_y + 500 * s_p + 4, 2)}" font-size="12" fill="${ink.main}">1,000′</text>`);

    const pcap = `Top-down, orthographic · ${comma(P.RWY_LEN, 0)}′ × ${fx(P.RWY_WID, 0)}′ · 1 px = ${fx(1 / s_p, 1)} ft`;
    A(`<text x="${fx(P.PLAN_MARGIN / 2, 2)}" y="${fx(PH - 20, 2)}" font-size="12" fill="${ink.cap}">${pcap}</text>`);
    A('</svg>');
    return o.join('\n');
  }

  // ------------------------------------------- glyph QA sheet (all digits, to scale)
  function renderGlyphSheet(S) {
    const P = S.P, gs = P.GLYPH_SCALE;
    const digits = '0123456789';
    const cell = P.DES_CHAR_W + P.DES_SPACING;
    const GW = (digits.length * cell + P.DES_SPACING) * gs;
    const GH = (P.DES_HT + 30) * gs;
    const g_base = (10 + P.DES_HT) * gs;
    const o = [];
    const A = s => o.push(s);
    A(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fx(GW, 2)} ${fx(GH, 2)}" width="${fx(GW, 2)}" ` +
      `height="${fx(GH, 2)}" font-family="Helvetica, Arial, sans-serif">`);
    A(`<rect width="${fx(GW, 2)}" height="${fx(GH, 2)}" fill="${P.COL_RUNWAY}"/>`);
    [...digits].forEach((ch, i) => {
      const gx = (P.DES_SPACING + i * cell) * gs;
      A(`<rect x="${fx(gx, 2)}" y="${fx(g_base - P.DES_HT * gs, 2)}" width="${fx(P.DES_CHAR_W * gs, 2)}" height="${fx(P.DES_HT * gs, 2)}" ` +
        `fill="none" stroke="#9ab" stroke-width="1" stroke-dasharray="4 3"/>`);
      const polys = glyphOutlines(S.G, ch, P.DES_CHAR_W, P.DES_HT, P.DES_STROKE_X, P.DES_STROKE_Z)
        .map(poly => poly.map(([x, z]) => [gx + x * gs, g_base - z * gs]));
      A(`<path d="${pathD(polys)}" fill="${P.COL_MARKING}" fill-rule="nonzero"/>`);
      A(`<text x="${fx(gx + P.DES_CHAR_W * gs / 2, 2)}" y="${fx(g_base + 6 * gs, 2)}" font-size="14" text-anchor="middle" ` +
        `fill="#ddd">${ch}</text>`);
    });
    const gcap = `Designator glyphs, top-down · cell ${pyG(P.DES_CHAR_W)}′ × ${pyG(P.DES_HT)}′ · strokes ${pyG(P.DES_STROKE_X)}′ across, ` +
      `${pyG(P.DES_STROKE_Z)}′ along · 1 px = ${pyG(1 / gs, 3)} ft`;
    A(`<text x="${fx(P.DES_SPACING * gs, 2)}" y="${fx(GH - 2 * gs, 2)}" font-size="13" fill="#ddd">${gcap}</text>`);
    A('</svg>');
    return o.join('\n');
  }

  /** Key numbers for display / verification. */
  function metrics(S) {
    const thrL = S.proj(S.corners[0]), thrR = S.proj(S.corners[1]), endR = S.proj(S.corners[2]);
    return {
      distAimFt: S.d_aim,
      distAimNm: S.d_aim / 6076.12,
      distThrFt: S.d_thr,
      thrBelowHorizonDeg: S.dep_thr,
      thrWidthDeg: S.w_thr,
      endBelowHorizonDeg: S.dep_end,
      endWidthDeg: S.w_end,
      runwaySpanDeg: S.dep_thr - S.dep_end,
      dipDeg: S.dip,
      runwayHeightPx: thrL[1] - endR[1],
      thrWidthPx: thrR[0] - thrL[0],
      viewDistOverWidth: S.view_D_over_W,
      centerlineStripes: S.n_cl,
    };
  }

  return { PARAMS, DEFAULTS, normalize, reciprocal, compute, renderPerspective, renderPlan, renderGlyphSheet,
           captionLines, metrics, glyphTable, glyphOutlines };
});
