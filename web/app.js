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

  function readHash() {
    const q = new URLSearchParams(location.hash.replace(/^#/, ''));
    const out = {};
    for (const p of RV.PARAMS) if (q.has(p.key)) out[p.key] = q.get(p.key);
    return out;
  }
  function writeHash() {
    const q = new URLSearchParams();
    for (const p of RV.PARAMS) if (params[p.key] !== p.def) q.set(p.key, params[p.key]);
    const h = q.toString();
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
    if (p.type === 'text') {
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
      range = document.createElement('input'); range.type = 'range';
      if (p.log) {
        range.min = 0; range.max = LOG_STEPS; range.step = 1;
        range.addEventListener('input', () => setParam(p.key, fromLog(p, +range.value), range));
      } else {
        range.min = p.min; range.max = p.max; range.step = p.step;
        range.addEventListener('input', () => setParam(p.key, +range.value, range));
      }
    }
    input.id = id;
    row.appendChild(input);
    if (range) row.appendChild(range);
    if (p.help) { const h = document.createElement('div'); h.className = 'help'; h.textContent = p.help; row.appendChild(h); }
    rows[p.key] = { p, row, input, range };
    return row;
  }

  function syncRow(key, except) {
    const { p, row, input, range } = rows[key];
    const v = params[key];
    if (input !== except) {
      if (p.type === 'color') input.value = expandHex(v);
      else if (p.type === 'text') input.value = v;
      else input.value = Number(v.toFixed(Math.max(decimals(p.step), 0) + 2));
    }
    if (range && range !== except) range.value = p.log ? toLog(p, v) : v;
    row.classList.toggle('changed', v !== p.def);
  }
  function syncAll() {
    for (const k in rows) syncRow(k);
    for (const det of document.querySelectorAll('#controls details')) {
      const n = det._keys.filter(k => params[k] !== RV.DEFAULTS[k]).length;
      det._count.textContent = n ? `${n} changed` : '';
    }
  }

  function setParam(key, value, source) {
    const next = RV.normalize({ ...params, [key]: value });
    // keep the default's exact spelling for colors (e.g. "#fff") so it still counts as default
    if (rows[key].p.type === 'color' && expandHex(next[key]) === expandHex(RV.DEFAULTS[key])) next[key] = RV.DEFAULTS[key];
    params = next;
    syncRow(key, source);
    const det = rows[key].row.closest('details');
    const n = det._keys.filter(k => params[k] !== RV.DEFAULTS[k]).length;
    det._count.textContent = n ? `${n} changed` : '';
    schedule();
  }

  // ---------------------------------------------------------------- render
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }

  const fmt = (x, d) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');

  function render() {
    writeHash();
    const S = RV.compute(params);
    svgText = view === 'plan' ? RV.renderPlan(S) : view === 'glyphs' ? RV.renderGlyphSheet(S) : RV.renderPerspective(S);
    const stage = $('#stage');
    stage.innerHTML = svgText;
    stage.classList.toggle('tall', view === 'plan');
    $('#warnings').textContent = S.warnings.join('  ·  ');

    const m = RV.metrics(S);
    const items = [
      ['Distance to aim point', `${fmt(m.distAimFt, 0)} ft (${fmt(m.distAimNm, 2)} NM)`],
      ['Distance to threshold', `${fmt(m.distThrFt, 0)} ft`],
      ['Threshold below horizon', `${fmt(m.thrBelowHorizonDeg, 2)}°`],
      ['Threshold width', `${fmt(m.thrWidthDeg, 3)}°`],
      ['Far end below horizon', `${fmt(m.endBelowHorizonDeg, 2)}°`],
      ['Far end width', `${fmt(m.endWidthDeg, 3)}°`],
      ['Runway vertical span', `${fmt(m.runwaySpanDeg, 2)}°`],
      ['Horizon dip', `${fmt(m.dipDeg, 2)}°`],
      ['Runway size in image', `${fmt(m.thrWidthPx, 1)} × ${fmt(m.runwayHeightPx, 1)} px`],
      ['True-scale viewing distance', `${fmt(m.viewDistOverWidth, 3)} × width`],
      ['Centerline stripes', String(m.centerlineStripes)],
    ];
    const box = $('#metrics');
    box.replaceChildren(...items.map(([k, v]) => {
      const d = document.createElement('div');
      const s = document.createElement('span'); s.textContent = k;
      const b = document.createElement('b'); b.textContent = v;
      d.append(s, b);
      return d;
    }));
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
  $('#btn-link').addEventListener('click', () => { writeHash(); copy(location.href, 'Link copied'); });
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

  window.addEventListener('hashchange', () => { params = RV.normalize(readHash()); syncAll(); schedule(); });

  buildControls();
  syncAll();
  selectTab(view);
})();
