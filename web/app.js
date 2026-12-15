/* UI for runway.js: builds controls from RunwayView.PARAMS, renders the selected view. */
(function () {
  'use strict';
  const RV = window.RunwayView;
  const $ = sel => document.querySelector(sel);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };

  // ---------------------------------------------------------------- state
  let params = RV.normalize(readHash());
  let view = ['perspective', 'plan', 'glyphs'].includes(store.get('rv.view')) ? store.get('rv.view') : 'perspective';

  // Advanced options: hidden until "Show advanced options" is on (they keep their layout slot).
  // Elements in index.html carry class="advanced"; these groups / settings get it here.
  const ADVANCED_GROUPS = new Set(['Centerline', 'Glyph shape', 'Horizon', 'Top-down view', 'Glyph sheet']);
  const ADVANCED_KEYS = new Set(['DES_HT', 'DES_CHAR_W', 'DES_SPACING', 'DES_STROKE_X', 'DES_STROKE_Z',
    'THR_START_FT', 'THR_LEN_FT', 'THR_W_FT', 'THR_GAP_FT', 'THR_CENTER_GAP_FT',
    'AIMPT_POS_FT', 'AIMPT_LEN_FT', 'TDZ_INTERVAL_FT', 'TDZ_LEN_FT', 'SHOW_VALUES']);
  let svgText = '';
  let lastScene = null;
  const APPROACH = ['H_FT', 'GS_DEG', 'ALONG_FT'];
  const isDerived = key => key === params.SOLVE_FOR;
  // "at default": numbers within a relative 1e-12 (so 908.113668772821 ≈ 100/tan 3° − 1000)
  const isDefault = key => {
    const v = params[key], d = RV.DEFAULTS[key];
    return typeof v === 'number' && typeof d === 'number' ? Math.abs(v - d) <= 1e-12 * Math.max(1, Math.abs(d)) : v === d;
  };
  const counts = key => key !== 'SOLVE_FOR' && !isDerived(key) && !isDefault(key);
  const hasDependents = new Set(RV.PARAMS.filter(p => p.activeIf).map(p => p.group));

  function readHash() {
    const q = new URLSearchParams(location.hash.replace(/^#/, ''));
    const out = {};
    for (const p of RV.PARAMS) if (q.has(p.key)) out[p.key] = q.get(p.key);
    return out;
  }
  // URL sync is debounced: replaceState on every slider frame is rate-limited by browsers
  // (throws / drops updates) and churns history state. flushHash() writes immediately.
  const HASH_DEBOUNCE_MS = 400;
  let hashTimer = 0;
  function scheduleHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(flushHash, HASH_DEBOUNCE_MS);
  }
  function flushHash() {
    clearTimeout(hashTimer);
    hashTimer = 0;
    writeHash();
  }
  function writeHash() {
    const q = new URLSearchParams();
    for (const p of RV.PARAMS) if (!isDerived(p.key) && !isDefault(p.key))
      q.set(p.key, p.type === 'bool' ? (params[p.key] ? '1' : '0') : params[p.key]);
    const h = q.toString();
    if (location.hash.replace(/^#/, '') === h) return;          // nothing to update
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }

  // ---------------------------------------------------------------- controls
  const decimals = step => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };
  const expandHex = c => (c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c).toLowerCase();
  const rows = {};
  const LOG_STEPS = 1000;
  const toLog = (p, v) => LOG_STEPS * Math.log(v / p.min) / Math.log(p.max / p.min);
  function fromLog(p, t) {   // slider position -> value, rounded to 3 significant figures and to step
    const v = p.min * Math.pow(p.max / p.min, t / LOG_STEPS);
    const r = Number(v.toPrecision(3));
    return Math.max(p.min, Math.min(p.max, Math.round(r / p.step) * p.step || p.min));
  }

  function buildControls() {
    const form = $('#controls');
    const groups = new Map();
    for (const p of RV.PARAMS) {
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    }
    const openGroups = new Set(JSON.parse(store.get('rv.open') || '["Quick presets","Eye & approach","Camera"]'));
    form.appendChild(buildPresets(openGroups));
    for (const [name, list] of groups) {
      const det = document.createElement('details');
      if (ADVANCED_GROUPS.has(name)) det.classList.add('advanced');
      det.open = openGroups.has(name);
      det.addEventListener('toggle', () => {
        det.open ? openGroups.add(name) : openGroups.delete(name);
        store.set('rv.open', JSON.stringify([...openGroups]));
      });
      const sum = document.createElement('summary');
      sum.textContent = name;
      const count = document.createElement('span');
      count.className = 'count';
      sum.appendChild(count);
      det.appendChild(sum);
      for (const p of list) {
        det.appendChild(buildRow(p));
        if (p.key === 'ALONG_FT') det.appendChild(buildAnimRow());
      }
      det._count = count; det._keys = list.map(p => p.key);
      form.appendChild(det);
    }
  }

  // "Quick presets": one button per entry in presets.js; applies the whole parameter set.
  function buildPresets(openGroups) {
    const name = 'Quick presets';
    const det = document.createElement('details');
    det.open = openGroups.has(name);
    det.addEventListener('toggle', () => {
      det.open ? openGroups.add(name) : openGroups.delete(name);
      store.set('rv.open', JSON.stringify([...openGroups]));
    });
    const sum = document.createElement('summary');
    sum.textContent = name;
    const list = document.createElement('div');
    list.className = 'presets';
    for (const pr of window.RunwayPresets || []) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = pr.name;
      b.addEventListener('click', () => {
        stopAnim();
        params = RV.normalize(pr.params);
        syncAll();
        schedule();
        toast(`Applied “${pr.name}”`);
      });
      list.appendChild(b);
    }
    det.append(sum, list);
    det._count = document.createElement('span'); det._keys = [];   // so syncAll can treat it like a group
    return det;
  }

  function buildRow(p) {
    const row = document.createElement('div');
    row.className = 'row';
    if (ADVANCED_KEYS.has(p.key)) row.classList.add('advanced');
    const id = 'p-' + p.key;
    const label = document.createElement('label');
    label.htmlFor = id;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.label;
    label.appendChild(name);
    if (p.unit) { const u = document.createElement('span'); u.className = 'unit'; u.textContent = p.unit; label.appendChild(u); }
    const reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'reset'; reset.textContent = '↺';
    reset.title = `Reset to ${p.def}`;
    reset.addEventListener('click', () => setParam(p.key, p.def));
    label.appendChild(reset);
    label.title = `${p.key} · default ${p.def}`;
    row.appendChild(label);

    let input, range = null;
    if (p.type === 'choice') {
      const solve = p.key === 'SOLVE_FOR';          // the approach solver gets adjustable/derived tags
      input = document.createElement('div');
      input.className = solve ? 'seg solve' : 'seg'; input.setAttribute('role', 'radiogroup');
      for (const [value, text] of p.options) {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.value = value;
        const nm = document.createElement('span'); nm.className = 'opt'; nm.textContent = text;
        b.append(nm);
        if (solve) { const tag = document.createElement('span'); tag.className = 'tag'; b.append(tag); }
        b.setAttribute('role', 'radio');
        b.addEventListener('click', () => (solve ? setSolveFor(value) : setParam(p.key, value)));
        input.appendChild(b);
      }
      row.classList.add('choice');
    } else if (p.type === 'text') {
      input = document.createElement('input'); input.type = 'text'; input.spellcheck = false;
      input.addEventListener('input', () => {
        setParam(p.key, input.value, input);
        // designators are reciprocal: editing one end fills in the other (when it's a valid 1–36)
        const other = { DES_TEXT: 'DES_TEXT_FAR', DES_TEXT_FAR: 'DES_TEXT' }[p.key];
        const r = other && RV.reciprocal(input.value);
        if (r !== null && r !== undefined) setParam(other, r);
      });
    } else if (p.type === 'bool') {
      input = document.createElement('input'); input.type = 'checkbox';
      input.addEventListener('change', () => setParam(p.key, input.checked, input));
      row.classList.add('bool');
    } else if (p.type === 'color') {
      input = document.createElement('input'); input.type = 'color';
      input.addEventListener('input', () => setParam(p.key, input.value, input));
    } else {
      input = document.createElement('input'); input.type = 'number';
      input.min = p.min; input.max = p.max; input.step = p.step;
      input.addEventListener('input', () => { if (input.value !== '' && Number.isFinite(+input.value)) setParam(p.key, +input.value, input); });
      input.addEventListener('change', () => syncRow(p.key));
      if (p.noSlider) {
        row.classList.add('noslider');                 // number box only
      } else {
        range = document.createElement('input'); range.type = 'range';
        if (p.log) {
          range.min = 0; range.max = LOG_STEPS; range.step = 1;
          range.addEventListener('input', () => setParam(p.key, fromLog(p, +range.value), range));
        } else {
          range.min = p.min; range.max = p.max; range.step = p.step;
          range.addEventListener('input', () => setParam(p.key, +range.value, range));
        }
      }
    }
    input.id = id;
    let mults = null;
    if (p.multipliers) {                              // quick ×n buttons beside the number box
      mults = document.createElement('div');
      mults.className = 'mults';
      for (const m of p.multipliers) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = `${m}x`; b.title = `Multiply by ${m}`;
        b.addEventListener('click', () => setParam(p.key, params[p.key] * m));
        mults.appendChild(b);
      }
      row.classList.add('has-mults');
      row.appendChild(mults);
    }
    const help = p.help ? Object.assign(document.createElement('div'), { className: 'help', textContent: p.help }) : null;
    if (help && p.type === 'choice') row.appendChild(help);      // choice: help sits between label and control
    row.appendChild(input);
    if (range) row.appendChild(range);
    if (help && p.type !== 'choice') row.appendChild(help);
    rows[p.key] = { p, row, input, range };
    return row;
  }

  function syncRow(key, except) {
    const { p, row, input, range } = rows[key];
    const v = params[key];
    const inactive = !!p.activeIf && !p.activeIf(params);
    row.classList.toggle('inactive', inactive);
    if (p.type === 'choice') {
      for (const b of input.children) {
        const on = b.dataset.value === v;
        b.setAttribute('aria-checked', String(on));
        b.disabled = inactive;
        const tag = b.querySelector('.tag');
        if (tag) tag.textContent = on ? 'derived' : 'adjustable';
      }
      row.classList.toggle('changed', counts(key));
      return;
    }
    const derived = isDerived(key);
    row.classList.toggle('derived', derived);
    input.disabled = derived || inactive;
    if (range) range.disabled = derived || inactive;
    for (const b of row.querySelectorAll('.mults button')) b.disabled = derived || inactive;
    if (input !== except) {
      if (p.type === 'color') input.value = expandHex(v);
      else if (p.type === 'text') input.value = v;
      else if (p.type === 'bool') input.checked = v;
      else input.value = Number(v.toFixed(Math.max(decimals(p.step), 0) + 2));
    }
    if (range && range !== except) range.value = p.log ? toLog(p, v) : v;
    row.classList.toggle('changed', counts(key));
  }
  function syncAll() {
    for (const k in rows) syncRow(k);
    syncAnimRow();
    for (const det of document.querySelectorAll('#controls details')) updateCount(det);
  }
  function updateCount(det) {
    const n = det._keys.filter(counts).length;
    det._count.textContent = n ? `${n} changed` : '';
  }

  // Switch which of height / glidepath / distance is derived. The values currently shown
  // (including the derived one) carry over, so the picture does not jump.
  function setSolveFor(key) {
    stopAnim();
    if (lastScene) for (const k of APPROACH) params[k] = lastScene.P[k];
    params = RV.normalize({ ...params, SOLVE_FOR: key });
    syncAll();
    schedule();
  }

  function setParam(key, value, source) {
    // preset choices (e.g. runway type) set their dependent options; a "manual" stripe count is kept
    const pre = rows[key] && rows[key].p.presets && rows[key].p.presets[value];
    if (pre) {
      const apply = { ...pre };
      if (apply.THR_MODE === 'AUTO' && params.THR_MODE === 'MANUAL') delete apply.THR_MODE;
      params = RV.normalize({ ...params, ...apply });
      for (const k of Object.keys(apply)) syncRow(k);
    }
    // Auto -> Manual threshold stripes: start from the count Auto was drawing
    if (key === 'THR_MODE' && value === 'MANUAL' && params.THR_MODE === 'AUTO' && lastScene)
      params = RV.normalize({ ...params, THR_COUNT: lastScene.thr_n });
    if (key === 'ALONG_FT' || key === 'AIM_FT') stopAnim();   // user took over the distance
    const next = RV.normalize({ ...params, [key]: value });
    // keep the default's exact spelling for colors (e.g. "#fff") so it still counts as default
    if (rows[key].p.type === 'color' && expandHex(next[key]) === expandHex(RV.DEFAULTS[key])) next[key] = RV.DEFAULTS[key];
    params = next;
    syncRow(key, source);
    if (hasDependents.has(rows[key].p.group))
      for (const k in rows) if (k !== key && rows[k].p.group === rows[key].p.group) syncRow(k);
    updateCount(rows[key].row.closest('details'));
    syncAnimRow();
    schedule();
  }

  // ---------------------------------------------------------------- distance animation
  // Counts the along-track distance down to 0 at ANIM_KT, one step per animation frame. The
  // distance is computed from wall-clock time since an anchor (not by summing frame times), so
  // it stays exact at any frame rate; a speed change re-anchors. The other free value
  // (glidepath when height is derived, height when glidepath is derived) is held constant.
  const FT_PER_NM = 6076;
  let anim = null;                           // { raf, t0, along0, kt, frames, fpsT, fps }
  let animBtn, animNote;

  function buildAnimRow() {
    const row = document.createElement('div');
    row.className = 'row anim';
    animBtn = document.createElement('button');
    animBtn.type = 'button';
    animBtn.addEventListener('click', () => (anim ? stopAnim() : startAnim()));
    animNote = document.createElement('div');
    animNote.className = 'help';
    row.append(animBtn, animNote);
    return row;
  }
  function syncAnimRow() {
    if (!animBtn) return;
    const allowed = params.SOLVE_FOR !== 'ALONG_FT';
    // play ▶ / stop ■ icons (static inline SVG, inherit the button color)
    animBtn.innerHTML = anim
      ? '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1"/></svg><span>Stop</span>'
      : '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z"/></svg><span>Animate distance to 0</span>';
    animBtn.disabled = !anim && (!allowed || params.ALONG_FT <= 0);
    animBtn.classList.toggle('running', !!anim);
    animBtn.closest('.row').classList.toggle('inactive', !allowed);
    if (!allowed) animNote.textContent = 'Available when height or glidepath is derived.';
    else if (anim) animNote.textContent = `${Math.round(params.ALONG_FT).toLocaleString('en-US')} ft to go · ${anim.fps ? anim.fps.toFixed(0) + ' fps' : ''}`;
    else {
      const held = params.SOLVE_FOR === 'H_FT' ? 'glidepath' : 'height';
      const secs = params.ALONG_FT / (params.ANIM_KT * FT_PER_NM / 3600);
      animNote.textContent = params.ALONG_FT > 0
        ? `Holds ${held} constant · ${secs.toFixed(1)} s at ${params.ANIM_KT} kt`
        : 'Distance is already 0.';
    }
  }
  function startAnim() {
    if (anim || params.SOLVE_FOR === 'ALONG_FT' || params.ALONG_FT <= 0) return;
    const t = performance.now();
    anim = { raf: 0, t0: t, along0: params.ALONG_FT, kt: params.ANIM_KT, frames: 0, fpsT: t, fps: 0 };
    anim.raf = requestAnimationFrame(tick);
    syncAnimRow();
  }
  function stopAnim() {
    if (!anim) return;
    cancelAnimationFrame(anim.raf);
    anim = null;
    syncAnimRow();
  }
  function tick() {
    if (!anim) return;
    const now = performance.now();
    if (params.ANIM_KT !== anim.kt) {                        // speed edited mid-run: re-anchor here
      anim.t0 = now; anim.along0 = params.ALONG_FT; anim.kt = params.ANIM_KT;
    }
    const ftPerSec = anim.kt * FT_PER_NM / 3600;
    const along = Math.max(0, anim.along0 - ftPerSec * (now - anim.t0) / 1000);
    params = RV.normalize({ ...params, ALONG_FT: along });
    syncRow('ALONG_FT');
    updateCount(rows.ALONG_FT.row.closest('details'));
    render();                                                 // draw in this frame, not the next
    anim.frames++;
    if (now - anim.fpsT >= 500) { anim.fps = anim.frames * 1000 / (now - anim.fpsT); anim.frames = 0; anim.fpsT = now; }
    if (along <= 0) { stopAnim(); return; }
    syncAnimRow();
    anim.raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- render
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }

  function render() {
    scheduleHash();
    const S = RV.compute(params);
    lastScene = S;
    showDerived(S);
    if (params.THR_MODE === 'AUTO') rows.THR_COUNT.input.value = S.thr_n;   // show the automatic count
    svgText = view === 'plan' ? RV.renderPlan(S) : view === 'glyphs' ? RV.renderGlyphSheet(S) : RV.renderPerspective(S);
    $('#view').innerHTML = svgText;
    $('#stage').classList.toggle('tall', view === 'plan');
    $('#warnings').textContent = S.warnings.join('  ·  ');
  }

  // The derived row shows the computed value (its input is disabled).
  function showDerived(S) {
    const { p, input, range } = rows[params.SOLVE_FOR];
    const v = S.P[params.SOLVE_FOR];
    input.value = Number(v.toFixed(decimals(p.step) + 2));
    if (range) range.value = p.log ? toLog(p, v) : v;
  }

  // ---------------------------------------------------------------- actions
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1600);
  }
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch (e) { window.prompt('Copy:', text); }
  }

  $('#btn-reset').addEventListener('click', () => { stopAnim(); params = RV.normalize({}); syncAll(); schedule(); });
  $('#btn-link').addEventListener('click', () => { flushHash(); copy(location.href, 'Link copied'); });
  // don't lose the last change if the page is closed or reloaded inside the debounce window
  window.addEventListener('pagehide', () => { if (hashTimer) flushHash(); });
  $('#btn-json').addEventListener('click', () => copy(JSON.stringify(params, null, 2), 'Params copied'));
  $('#btn-download').addEventListener('click', () => {
    const name = { perspective: 'runway_view.svg', plan: 'runway_plan.svg', glyphs: 'runway_glyphs.svg' }[view];
    const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const tabs = [...document.querySelectorAll('nav.tabs [data-view]')];
  function selectTab(v) {
    view = v; store.set('rv.view', v);
    tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.view === v)));
    schedule();
  }
  tabs.forEach(t => t.addEventListener('click', () => selectTab(t.dataset.view)));

  // Scroll wheel over the preview adjusts the along-track distance (when it isn't derived).
  // Scaled on the distance to the aim point, ~14% per notch: wheel up = closer, down = farther.
  // If the view overflows the stage (e.g. "Fit to window" off), the wheel scrolls it as usual.
  const stageEl = $('#stage');
  stageEl.addEventListener('wheel', e => {
    if (params.SOLVE_FOR === 'ALONG_FT') return;                       // distance is locked
    if (stageEl.scrollHeight > stageEl.clientHeight + 1 || stageEl.scrollWidth > stageEl.clientWidth + 1) return;
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stageEl.clientHeight : 1);
    const d = params.ALONG_FT + params.AIM_FT;                          // to the aim point
    const next = Math.max(1, d > 10 ? d * Math.exp(dy * 0.0015) : d + dy * 0.1);   // stop 1 ft before the aim point
    setParam('ALONG_FT', next - params.AIM_FT);
  }, { passive: false });

  const fit = $('#fit');
  fit.checked = store.get('rv.fit') !== '0';
  $('#stage').classList.toggle('fit', fit.checked);
  fit.addEventListener('change', () => { $('#stage').classList.toggle('fit', fit.checked); store.set('rv.fit', fit.checked ? '1' : '0'); });

  const adv = $('#show-advanced');
  function setAdvanced(on) {
    adv.checked = on;
    document.body.classList.toggle('show-advanced', on);
    store.set('rv.advanced', on ? '1' : '0');
    if (!on && view === 'glyphs') selectTab('perspective');     // its tab is now hidden
  }
  adv.addEventListener('change', () => setAdvanced(adv.checked));
  setAdvanced(store.get('rv.advanced') === '1');

  window.addEventListener('hashchange', () => {   // URL edited by hand: it wins over any pending write
    clearTimeout(hashTimer); hashTimer = 0;
    stopAnim();
    params = RV.normalize(readHash()); syncAll(); schedule();
  });

  buildControls();
  syncAll();
  selectTab(view);
})();
