#!/usr/bin/env node
/*
 * Command-line renderer: writes runway_view.svg, runway_plan.svg and runway_glyphs.svg.
 *
 *   node cli.js [--out DIR] [--params file.json] [--KEY=value ...]
 *
 * KEY is any parameter name from runway.js (e.g. --H_FT=1000 --CAM_PITCH_DEG=-3).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const RV = require('./runway.js');

let outDir = '.';
const params = {};
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') outDir = args[++i];
  else if (a === '--params') Object.assign(params, JSON.parse(fs.readFileSync(args[++i], 'utf8')));
  else if (a === '-h' || a === '--help') {
    console.log('usage: node cli.js [--out DIR] [--params file.json] [--KEY=value ...]\n\nParameters:');
    for (const p of RV.PARAMS) console.log(`  ${p.key.padEnd(14)} ${String(p.def).padEnd(10)} ${p.group} / ${p.label}${p.unit ? ' (' + p.unit + ')' : ''}`);
    process.exit(0);
  } else {
    const m = /^--([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(a);
    if (!m || !(m[1] in RV.DEFAULTS)) { console.error(`unknown argument: ${a}`); process.exit(2); }
    params[m[1]] = m[2];
  }
}

const S = RV.compute(params);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'runway_view.svg'), RV.renderPerspective(S));
fs.writeFileSync(path.join(outDir, 'runway_plan.svg'), RV.renderPlan(S));
fs.writeFileSync(path.join(outDir, 'runway_glyphs.svg'), RV.renderGlyphSheet(S));
for (const t of RV.captionLines(S)) console.log(t);
for (const w of S.warnings) console.warn('warning: ' + w);
const m = RV.metrics(S);
console.log('runway px height:', m.runwayHeightPx, 'thr width px:', m.thrWidthPx);
