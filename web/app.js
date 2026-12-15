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
  let svgText = '';
  let lastScene = null;
  const APPROACH = ['H_FT', 'GS_DEG', 'ALONG_FT'];
  const isDerived = key => key === params.SOLVE_FOR;
  const counts = key => key !== 'SOLVE_FOR' && !isDerived(key) && params[key] !== RV.DEFAULTS[key];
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
    for (const p of RV.PARAMS) if (!isDerived(p.key) && params[p.key] !== p.def) q.set(p.key, params[p.key]);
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
    const openGroups = new Set(JSON.parse(store.get('rv.open') || '["Eye & approach","Camera"]'));
    for (const [name, list] of groups) {
      const det = document.createElement('details');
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
      for (const p of list) det.appendChild(buildRow(p));
      det._count = count; det._keys = list.map(p => p.key);
      form.appendChild(det);
    }
  }

  function buildRow(p) {
    const row = document.createElement('div');
    row.className = 'row';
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
      input.addEventListener('input', () => setParam(p.key, input.value, input));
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
    if (input !== except) {
      if (p.type === 'color') input.value = expandHex(v);
      else if (p.type === 'text') input.value = v;
      else input.value = Number(v.toFixed(Math.max(decimals(p.step), 0) + 2));
    }
    if (range && range !== except) range.value = p.log ? toLog(p, v) : v;
    row.classList.toggle('changed', counts(key));
  }
  function syncAll() {
    for (const k in rows) syncRow(k);
    for (const det of document.querySelectorAll('#controls details')) updateCount(det);
  }
  function updateCount(det) {
    const n = det._keys.filter(counts).length;
    det._count.textContent = n ? `${n} changed` : '';
  }

  // Switch which of height / glidepath / distance is derived. The values currently shown
  // (including the derived one) carry over, so the picture does not jump.
  function setSolveFor(key) {
    if (lastScene) for (const k of APPROACH) params[k] = lastScene.P[k];
    params = RV.normalize({ ...params, SOLVE_FOR: key });
    syncAll();
    schedule();
  }

  function setParam(key, value, source) {
    const next = RV.normalize({ ...params, [key]: value });
    // keep the default's exact spelling for colors (e.g. "#fff") so it still counts as default
    if (rows[key].p.type === 'color' && expandHex(next[key]) === expandHex(RV.DEFAULTS[key])) next[key] = RV.DEFAULTS[key];
    params = next;
    syncRow(key, source);
    if (hasDependents.has(rows[key].p.group))
      for (const k in rows) if (k !== key && rows[k].p.group === rows[key].p.group) syncRow(k);
    updateCount(rows[key].row.closest('details'));
    schedule();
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
    svgText = view === 'plan' ? RV.renderPlan(S) : view === 'glyphs' ? RV.renderGlyphSheet(S) : RV.renderPerspective(S);
    const stage = $('#stage');
    stage.innerHTML = svgText;
    stage.classList.toggle('tall', view === 'plan');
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

  $('#btn-reset').addEventListener('click', () => { params = RV.normalize({}); syncAll(); schedule(); });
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

  const fit = $('#fit');
  fit.checked = store.get('rv.fit') !== '0';
  $('#stage').classList.toggle('fit', fit.checked);
  fit.addEventListener('change', () => { $('#stage').classList.toggle('fit', fit.checked); store.set('rv.fit', fit.checked ? '1' : '0'); });

  window.addEventListener('hashchange', () => {   // URL edited by hand: it wins over any pending write
    clearTimeout(hashTimer); hashTimer = 0;
    params = RV.normalize(readHash()); syncAll(); schedule();
  });

  buildControls();
  syncAll();
  selectTab(view);
})();
