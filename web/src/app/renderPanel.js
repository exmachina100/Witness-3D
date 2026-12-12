/**
 * The right panel's render controls as a panel to work with, not a list of sliders (the user's ask,
 * 2026-12-12): LOOKS (one click sets the light and the finish), then LIGHT, FINISH and EFFECTS
 * sections that open and close, and every slider as a compact scrub field (drag to change, the
 * value always shown, double-click for the default). The light ball and the lens dial stay the
 * first controls; these fields mirror them as numbers.
 *
 * Nothing is removed: the same inputs, with their data-ids and handlers, are moved and dressed.
 * A look sets values through the inputs (events), so the app's own handlers do the work.
 */

/** Looks: a few start points, each a set of input values. `swatch` is a CSS background for its tile. */
export const LOOKS = [
    {
        id: 'studio', name: 'Studio', use: 'Grey studio and soft key light. The default.',
        swatch: 'radial-gradient(circle at 38% 32%, #f4f4f2 0 18%, #9a9ca1 46%, #3b3d42 74%)',
        set: { env: 'studio', stage: 'studio', 'env-int': 1, 'key-int': 2, 'key-k': 6600, toneMap: 'aces', exposure: 1, bloom: 0, vignette: 0, grain: 0 },
    },
    {
        id: 'dark', name: 'Dark product', use: 'Dark stage with rim lights. For product shots.',
        swatch: 'radial-gradient(circle at 70% 30%, #ffffff 0 6%, #55585f 22%, #141518 60%)',
        set: { env: 'rim', stage: 'studio', 'env-int': 1.2, 'key-int': 2.6, 'key-k': 6600, toneMap: 'aces', exposure: 0.9, bloom: 0.15, vignette: 0.35, grain: 0 },
    },
    {
        id: 'warm', name: 'Warm', use: 'Soft box and warm key light.',
        swatch: 'radial-gradient(circle at 38% 32%, #fff1dc 0 16%, #c9a27a 46%, #4a3a2c 78%)',
        set: { env: 'softbox', stage: 'studio', 'env-int': 1, 'key-int': 2.2, 'key-k': 3800, toneMap: 'aces', exposure: 1.05, bloom: 0.05, vignette: 0.2, grain: 0 },
    },
    {
        id: 'daylight', name: 'Daylight', use: 'Open sky and a clear floor with a shadow.',
        swatch: 'linear-gradient(180deg, #9fc3ea 0%, #dfe9f3 55%, #c9c6bf 56%, #8d8a83 100%)',
        set: { env: 'sky', stage: 'shadow', 'env-int': 1, toneMap: 'agx', exposure: 1, bloom: 0, vignette: 0, grain: 0 },
    },
    {
        id: 'overcast', name: 'Overcast', use: 'Even, soft light. True colours.',
        swatch: 'linear-gradient(180deg, #e6e7e9 0%, #c3c5c8 60%, #8f9195 100%)',
        set: { env: 'overcast', stage: 'shadow', 'env-int': 1.1, toneMap: 'neutral', exposure: 1.1, bloom: 0, vignette: 0, grain: 0 },
    },
    {
        id: 'sunset', name: 'Sunset', use: 'Low warm sun and long shadows.',
        swatch: 'linear-gradient(180deg, #2f3550 0%, #c46a4a 52%, #f2b36b 64%, #3a2a24 100%)',
        set: { env: 'sunset', stage: 'studio', 'env-int': 1, 'key-int': 2.4, 'key-k': 3000, toneMap: 'agx', exposure: 1, bloom: 0.2, vignette: 0.25, grain: 0.05 },
    },
];

/** Which section each control goes in, by its data-id or data-fin. */
export const SECTIONS = [
    { id: 'light', name: 'LIGHT', ids: ['env-select', 'hdr-load', 'env-rot', 'env-int', 'bg-select', 'bg-top', 'bg-blur', 'stage', 'key-reset', 'key-az', 'key-el', 'key-int', 'key-k'] },
    { id: 'finish', name: 'FINISH', ids: ['toneMap', 'exposure', 'bloom', 'sharpen', 'vignette', 'grain'] },
    { id: 'effects', name: 'EFFECTS', ids: ['bounce', 'render-edges', 'shade-ground', 'denoise', 'ao-radius', 'ao-falloff', 'shade-max'] },
];

/** Units shown after a field's value (by data-id, data-fin or id). */
const UNITS = { 'key-az': '°', 'key-el': '°', 'env-rot': '°', rotation: '°', 'key-k': 'K', fov: '°' };

/** The value of a range input as text: as many decimals as its step, and its unit. */
export function scrubText(value, step, unit = '') {
    const s = String(step ?? 1);
    const dec = s.includes('.') ? s.split('.')[1].length : 0;
    return `${Number(value).toFixed(dec)}${unit}`;
}

/** The value a drag of `dx` pixels over a field `width` wide gives: the whole range over two widths, on the step. */
export function scrubValue(start, dx, width, min, max, step, fine = false) {
    const span = (max - min) / Math.max(1, width * 2) * (fine ? 0.1 : 1);
    const v = start + dx * span;
    const snapped = step > 0 ? Math.round((v - min) / step) * step + min : v;
    return Math.min(max, Math.max(min, +snapped.toFixed(6)));
}

const keyOf = el => el.dataset.id ?? el.dataset.fin ?? el.id;

/** Sets an input as a person would: value, then the event the app listens for. */
function drive(el, value) {
    if (!el) return;
    if (el.tagName === 'SELECT') {
        if (![...el.options].some(o => o.value === String(value))) return;
        el.value = String(value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
        el.value = String(value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

/** Applies a look to the panel `root`. */
export function applyLook(root, look) {
    const find = k => root.querySelector(`[data-id="${k}"], [data-fin="${k}"]`);
    for (const [k, v] of Object.entries(look.set)) drive(find(k === 'env' ? 'env-select' : k), v);
}

/** A range input dressed as a scrub field in its `.field` row (the row's label names it). */
function scrubField(field, input) {
    const show = dressRange(input, field, field.querySelector('label')?.textContent ?? '');
    field.classList.add('scrub');
    return show;
}

/**
 * Dresses a range input as a scrub field: a face appended to `host` shows `name`, the value and a
 * fill; drag it to change the value (Shift: fine), click to set, double-click for the default.
 * The input stays (keyboard, events, ids). Returns a function that shows the input's value again.
 */
export function dressRange(input, host, name = input.getAttribute('aria-label') ?? '') {
    const face = document.createElement('div');
    face.className = 'scrub-face';
    face.title = input.title || name;
    face.innerHTML = '<span class="scrub-fill"></span><span class="scrub-name"></span><output class="scrub-value"></output>';
    face.querySelector('.scrub-name').textContent = name;
    const out = face.querySelector('.scrub-value');
    const fill = face.querySelector('.scrub-fill');
    const min = () => Number(input.min || 0), max = () => Number(input.max || 1), step = () => Number(input.step || 1);
    const show = () => {
        const v = Number(input.value);
        out.textContent = scrubText(v, input.step, UNITS[keyOf(input)]);
        fill.style.width = `${(100 * (v - min()) / Math.max(1e-9, max() - min())).toFixed(1)}%`;
    };
    const set = v => { if (String(v) === input.value) return; input.value = String(v); input.dispatchEvent(new Event('input', { bubbles: true })); show(); };
    face.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        face.setPointerCapture(e.pointerId);
        face.classList.add('busy');
        const x0 = e.clientX, v0 = Number(input.value), w = face.getBoundingClientRect().width;
        const move = ev => set(scrubValue(v0, ev.clientX - x0, w, min(), max(), step(), ev.shiftKey));
        const up = ev => {
            face.removeEventListener('pointermove', move); face.removeEventListener('pointerup', up);
            face.classList.remove('busy');
            // A click without a drag puts the value where the pointer is.
            if (Math.abs(ev.clientX - x0) < 3) { const b = face.getBoundingClientRect(); set(scrubValue(min(), ev.clientX - b.left, b.width / 2, min(), max(), step())); }
            input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        face.addEventListener('pointermove', move);
        face.addEventListener('pointerup', up);
    });
    face.addEventListener('dblclick', () => { set(input.defaultValue); input.dispatchEvent(new Event('change', { bubbles: true })); });
    input.addEventListener('input', show);
    input.addEventListener('change', show);
    input.classList.add('scrub-input');
    host.append(face);
    show();
    return show;
}

/**
 * Dresses the range rows named by `ids` (data-id) under `root` as drag fields in their `.field`
 * rows. An <output> right after a row (a separate value line) is hidden: the field shows the value.
 * Values the app sets in code show again every 400 ms while the row is visible.
 */
export function dressFields(root, ids) {
    const shows = [];
    for (const id of ids) {
        const input = root.querySelector(`input[type="range"][data-id="${id}"]`);
        const field = input?.closest('.field');
        if (!field || field.classList.contains('scrub')) continue;
        shows.push([field, scrubField(field, input)]);
        if (field.nextElementSibling?.tagName === 'OUTPUT') field.nextElementSibling.hidden = true;
    }
    if (shows.length) setInterval(() => { for (const [field, show] of shows) if (field.offsetParent) show(); }, 400);
    return shows.length;
}

/**
 * Makes a heading open and close the elements after it in its box; `key` keeps the state in `store`.
 * Returns the heading as a button-like element.
 */
export function foldable(head, body, key, store = null, startOpen = true) {
    const saved = (() => { try { return JSON.parse(store?.getItem('w3d-folds') ?? '{}'); } catch { return {}; } })();
    let open = saved[key] ?? startOpen;
    head.classList.add('fold-head');
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    const apply = () => { head.setAttribute('aria-expanded', String(open)); for (const el of body) el.classList.toggle('fold-shut', !open); };
    const flip = () => {
        open = !open; apply();
        try { const all = JSON.parse(store?.getItem('w3d-folds') ?? '{}'); all[key] = open; store?.setItem('w3d-folds', JSON.stringify(all)); } catch { /* private mode */ }
    };
    head.addEventListener('click', flip);
    head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    apply();
    return head;
}

/**
 * Lays out the render options in `options` (the right panel's [data-id=render-options]) with LOOKS,
 * sections and scrub fields. `store` keeps which sections are open (localStorage in the app).
 */
export function layoutRenderPanel(options, { store = null } = {}) {
    if (!options || options.dataset.laid) return null;
    options.dataset.laid = '1';
    options.classList.add('render-panel');
    const open = (() => { try { return JSON.parse(store?.getItem('w3d-render-sections') ?? 'null') ?? { light: true, finish: true, effects: false }; } catch { return { light: true, finish: true, effects: false }; } })();
    const fieldOf = el => el.closest('.field') ?? el;

    // LOOKS: one row of tiles.
    const looks = document.createElement('div');
    looks.className = 'rp-looks';
    looks.setAttribute('role', 'group');
    looks.setAttribute('aria-label', 'Looks');
    for (const look of LOOKS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.look = look.id;
        b.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-label', look.name);
        b.title = `${look.name}. ${look.use}`;
        b.style.setProperty('--look', look.swatch);
        b.onclick = () => {
            applyLook(options, look);
            for (const o of looks.children) o.setAttribute('aria-pressed', String(o === b));
            refresh();
        };
        looks.append(b);
    }
    // A change by hand means the picture is no longer that look.
    options.addEventListener('input', e => { if (e.isTrusted) for (const o of looks.children) o.setAttribute('aria-pressed', 'false'); });

    const shows = [];
    const sections = SECTIONS.map(sec => {
        const box = document.createElement('section');
        box.className = 'rp-sec';
        box.dataset.sec = sec.id;
        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'rp-head';
        head.textContent = sec.name;
        head.setAttribute('aria-expanded', String(!!open[sec.id]));
        const body = document.createElement('div');
        body.className = 'rp-body';
        body.hidden = !open[sec.id];
        head.onclick = () => {
            body.hidden = !body.hidden;
            head.setAttribute('aria-expanded', String(!body.hidden));
            open[sec.id] = !body.hidden;
            try { store?.setItem('w3d-render-sections', JSON.stringify(open)); } catch { /* private mode */ }
        };
        const moved = new Set();
        for (const id of sec.ids) {
            const el = options.querySelector(`[data-id="${id}"], [data-fin="${id}"]`) ?? options.ownerDocument.querySelector(`[data-id="${id}"]`);
            if (!el) continue;
            const f = fieldOf(el);
            if (moved.has(f)) continue;
            moved.add(f);
            // Gradient colours and blur rows follow the background row they belong to.
            body.append(f);
            if (el.type === 'range') shows.push(scrubField(f, el));
            // A row that is only an on/off icon becomes a small key, several to a line (its tooltip names it).
            else if (f.matches('.field') && f.querySelectorAll('button').length === 1 && el.matches('button[aria-pressed]') && !f.querySelector('select, input')) f.classList.add('rp-toggle');
        }
        // Rows with a range side by side, two to a line; others full width.
        box.append(head, body);
        return box;
    });
    // Rows not named in a section stay at the end of EFFECTS (nothing is lost).
    const effects = sections.at(-1).querySelector('.rp-body');
    for (const f of [...options.children]) {
        if (f.dataset.id === 'render-reset') continue;
        if (f.matches('.field, .chips, .stepper')) {
            effects.append(f);
            const r = f.querySelector('input[type=range]');
            if (r) shows.push(scrubField(f, r));
        }
    }
    const reset = options.querySelector('[data-id="render-reset"]');
    options.prepend(looks, ...sections);
    if (reset) options.append(reset);

    // Values set without an event (reset, a saved file, the light ball's reset) show on the next look.
    const refresh = () => { for (const s of shows) s(); };
    options.addEventListener('click', () => setTimeout(refresh, 0));
    if (typeof setInterval === 'function') setInterval(() => { if (options.offsetParent) refresh(); }, 400);
    return { refresh, looks, sections };
}
