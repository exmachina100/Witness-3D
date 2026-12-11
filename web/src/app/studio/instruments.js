// Studio instruments (both layouts, each in its own style via studio.css): parameters as on-screen objects instead of rows of
// sliders. A lens dial for the camera (focal ring with prime detents, EV ring), a light ball for the
// key light (drag the sun over the ball, intensity and colour temperature arcs) and a material card
// for the picked body (roughness, metal, clearcoat, transmission arcs round a swatch). Each one only
// drives the panel's own inputs (input while dragging, change on release), so every value stays in
// the panel too and nothing exists only here.
import { icon } from '../icons.js';
import { arcPath, arcScale, detent, discToSun, fovToFocal, focalToFov, kelvinToHex, polar, PRIMES, screenAngle, sunToDisc } from './instrument-math.js';

const NS = 'http://www.w3.org/2000/svg';
let labelIds = 0;
const D = Math.PI / 180;
const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent?.appendChild(n);
    return n;
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function pulse(node, cls) {
    if (reduced()) return;
    node.classList.remove(cls);
    void node.getBoundingClientRect();
    node.classList.add(cls);
}
/** Set an input as the panel would: input while dragging, change once let go. */
function drive(input, value, final) {
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (final) input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * A draggable ring on `svg`: an arc from a0 to a1 (degrees, clockwise from 12) carrying min..max.
 * get() reads the value now; set(v, final) writes it. `stops` click like detents within `pull`.
 */
function ring(svg, { cx, cy, r, a0, a1, min, max, get, set, stops = [], pull = 0, label = '', fmt = v => v.toFixed(2), grad = null, title = '' }) {
    const s = arcScale(a0 * D, a1 * D, min, max);
    const g = el('g', { class: 'inst-ring', role: 'slider', tabindex: '0', 'aria-label': title || label, 'aria-valuemin': min, 'aria-valuemax': max }, svg);
    el('title', {}, g).textContent = title || label;
    el('path', { d: arcPath(cx, cy, r, a0 * D, a1 * D), class: 'inst-track' }, g);
    if (grad) {
        // A coloured scale (kelvin): short segments, each its own colour.
        const n = 24;
        for (let i = 0; i < n; i++) {
            const t0 = a0 + (a1 - a0) * i / n, t1 = a0 + (a1 - a0) * (i + 1) / n;
            el('path', { d: arcPath(cx, cy, r, t0 * D, t1 * D), class: 'inst-grad', stroke: grad(min + (max - min) * (i + 0.5) / n) }, g);
        }
    }
    for (const st of stops) {
        const a = s.angleOf(st), [x0, y0] = polar(cx, cy, r - 4, a), [x1, y1] = polar(cx, cy, r + 4, a);
        el('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'inst-tick' }, g);
    }
    const fill = el('path', { class: 'inst-fill' }, g);
    const hit = el('path', { d: arcPath(cx, cy, r, a0 * D, a1 * D), class: 'inst-hit' }, g);
    const knob = el('circle', { r: 5, class: 'inst-knob' }, g);
    // The label runs along its own ring, just outside it, from the ring's start (rings never share it).
    const pathId = `inst-lab-${++labelIds}`;
    el('path', { id: pathId, d: arcPath(cx, cy, r + 4, a0 * D, a1 * D), fill: 'none', stroke: 'none' }, g);
    const tag = el('textPath', { href: `#${pathId}`, startOffset: '6%' }, el('text', { class: 'inst-label' }, g));
    let held = null;
    function draw() {
        const v = get(), a = s.angleOf(v);
        fill.setAttribute('d', grad ? '' : arcPath(cx, cy, r, a0 * D, Math.max(a0 * D + 1e-4, a)));
        const [x, y] = polar(cx, cy, r, a);
        knob.setAttribute('cx', x); knob.setAttribute('cy', y);
        tag.textContent = `${label} ${fmt(v)}`;
        g.setAttribute('aria-valuenow', v);
    }
    function at(e, final) {
        const b = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, k = vb.width / b.width;
        let v = s.valueAt(screenAngle((e.clientX - b.left) * k, (e.clientY - b.top) * k, cx, cy));
        const d = pull ? detent(v, stops, pull) : null;
        if (d !== held) { held = d; if (d !== null) pulse(knob, 'f-catch'); }
        if (d !== null) v = d;
        set(v, final);
        draw();
    }
    g.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        g.setPointerCapture(e.pointerId);
        g.classList.add('busy');
        at(e, false);
        const move = ev => at(ev, false);
        const up = ev => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.classList.remove('busy'); at(ev, true); pulse(knob, 'f-settle'); };
        g.addEventListener('pointermove', move);
        g.addEventListener('pointerup', up);
    });
    g.addEventListener('keydown', e => {
        const step = (max - min) / 50 * (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0);
        if (!step) return;
        e.preventDefault();
        set(Math.min(max, Math.max(min, get() + step)), true);
        draw();
    });
    void hit;
    draw();
    return { draw };
}

function card(cls, title, w, h) {
    const box = document.createElement('div');
    box.className = `inst ${cls}`;
    box.hidden = true;
    const head = document.createElement('div');
    head.className = 'inst-head';
    head.textContent = title;
    box.appendChild(head);
    const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h }, box);
    return { box, head, svg };
}

/** The lens dial: focal length (FOV) ring with prime detents, EV ring (exposure), auto orbit. */
function lensDial($, orbitIcon = null) {
    const { box, svg } = card('inst-lens', 'LENS', 200, 196);
    const cx = 100, cy = 100;
    for (const r of [22, 30, 38]) el('circle', { cx, cy, r, class: 'inst-glass' }, svg);
    const mm = el('text', { x: cx, y: cy + 4, class: 'inst-big', 'text-anchor': 'middle' }, svg);
    const fov = $('fov'), exp = $('exposure');
    const focal = ring(svg, {
        cx, cy, r: 82, a0: -130, a1: 130, min: Math.round(fovToFocal(Number(fov.max))), max: Math.round(fovToFocal(Number(fov.min))),
        get: () => fovToFocal(Number(fov.value)), set: (v, f) => drive(fov, focalToFov(v).toFixed(2), f),
        stops: PRIMES, pull: 1.6, label: 'MM', fmt: v => Math.round(v), title: 'Focal length (the field of view as a full-frame lens); clicks at 20, 24, 28, 35, 50, 85 mm',
    });
    const ev = ring(svg, {
        cx, cy, r: 60, a0: -120, a1: 120, min: Math.log2(Number(exp.min)), max: Math.log2(Number(exp.max)),
        get: () => Math.log2(Number(exp.value)), set: (v, f) => drive(exp, (2 ** v).toFixed(3), f),
        stops: [0], pull: 0.12, label: 'EV', fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), title: 'Exposure in stops (0 = as lit)',
    });
    const orbit = document.createElement('button');
    orbit.className = 'inst-chip';
    orbit.title = 'Auto orbit: the view turns slowly about the model';
    if (orbitIcon) { orbit.innerHTML = orbitIcon; orbit.classList.add('inst-chip-ico'); orbit.setAttribute('aria-label', 'Turntable'); orbit.title = 'Turntable. The view turns around the model.'; } else orbit.textContent = 'ORBIT';
    orbit.onclick = () => { const r = $('rotate'); r.checked = !r.checked; r.dispatchEvent(new Event('change', { bubbles: true })); draw(); };
    box.appendChild(orbit);
    function draw() { focal.draw(); ev.draw(); mm.textContent = `${Math.round(fovToFocal(Number(fov.value)))} mm`; orbit.setAttribute('aria-pressed', String($('rotate').checked)); }
    for (const i of [fov, exp]) i.addEventListener('input', draw);
    return { box, draw };
}

/** The light ball: drag the sun over the ball; intensity and colour temperature arcs. */
function lightBall($) {
    const { box, svg } = card('inst-light', 'KEY LIGHT', 200, 196);
    const cx = 100, cy = 100, R = 48;
    const defs = el('defs', {}, svg);
    const shade = el('radialGradient', { id: 'inst-ball-shade', cx: '0.5', cy: '0.5', r: '0.75' }, defs);
    const s0 = el('stop', { offset: '0', 'stop-color': '#fff' }, shade);
    el('stop', { offset: '0.55', 'stop-color': 'var(--inst-ball-mid, #c9c7c0)' }, shade);
    el('stop', { offset: '1', 'stop-color': 'var(--inst-ball-dark, #6f6d68)' }, shade);
    el('circle', { cx, cy, r: R, fill: 'url(#inst-ball-shade)', class: 'inst-ball' }, svg);
    for (const k of [0.33, 0.66]) el('circle', { cx, cy, r: R * k, class: 'inst-glass' }, svg);
    const sun = el('circle', { r: 7, class: 'inst-sun' }, svg);
    el('title', {}, sun).textContent = 'Drag the sun: where the key light comes from (rim = low, centre = overhead)';
    const az = $('key-az'), elv = $('key-el'), inten = $('key-int'), kel = $('key-k');
    const power = ring(svg, {
        cx, cy, r: 80, a0: -135, a1: -15, min: Number(inten.min), max: Number(inten.max),
        get: () => Number(inten.value), set: (v, f) => drive(inten, v.toFixed(2), f), label: 'INT', fmt: v => v.toFixed(1), title: 'Key light intensity',
    });
    const temp = ring(svg, {
        cx, cy, r: 80, a0: 15, a1: 135, min: Number(kel.min), max: Number(kel.max),
        get: () => Number(kel.value), set: (v, f) => drive(kel, Math.round(v / 50) * 50, f), stops: [3200, 5600, 6500], pull: 180,
        label: 'K', fmt: v => Math.round(v), grad: kelvinToHex, title: 'Key light colour temperature (kelvin); clicks at 3200 tungsten, 5600 daylight, 6500 D65',
    });
    function draw() {
        const [x, y] = sunToDisc(Number(az.value), Number(elv.value));
        sun.setAttribute('cx', cx + x * R); sun.setAttribute('cy', cy - y * R);
        sun.setAttribute('fill', kelvinToHex(Number(kel.value)));
        shade.setAttribute('cx', String(0.5 + x * 0.32)); shade.setAttribute('cy', String(0.5 - y * 0.32));
        s0.setAttribute('stop-color', kelvinToHex(Number(kel.value)));
        power.draw(); temp.draw();
    }
    sun.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        sun.setPointerCapture(e.pointerId);
        sun.classList.add('busy');
        const at = (ev, final) => {
            const b = svg.getBoundingClientRect(), k = 200 / b.width;
            const s = discToSun(((ev.clientX - b.left) * k - cx) / R, (cy - (ev.clientY - b.top) * k) / R);
            drive(az, s.azimuth.toFixed(1), final);
            drive(elv, Math.max(Number(elv.min), s.elevation).toFixed(1), final);
            draw();
        };
        const move = ev => at(ev, false);
        const up = ev => { sun.removeEventListener('pointermove', move); sun.removeEventListener('pointerup', up); sun.classList.remove('busy'); at(ev, true); pulse(sun, 'f-settle'); };
        sun.addEventListener('pointermove', move);
        sun.addEventListener('pointerup', up);
    });
    for (const i of [az, elv, inten, kel]) i.addEventListener('input', draw);
    return { box, draw };
}

/** The material card: the picked body's swatch with roughness, metal, clearcoat and transmission arcs. */
function materialCard($, nameOf) {
    const { box, head, svg } = card('inst-mat', 'MATERIAL', 220, 170);
    const cx = 110, cy = 118;
    const defs = el('defs', {}, svg);
    const shade = el('radialGradient', { id: 'inst-mat-shade', cx: '0.36', cy: '0.32', r: '0.8' }, defs);
    const hi = el('stop', { offset: '0', 'stop-color': '#fff' }, shade);
    const mid = el('stop', { offset: '0.2' }, shade);
    const lo = el('stop', { offset: '1' }, shade);
    const sw = el('circle', { cx, cy, r: 34, fill: 'url(#inst-mat-shade)', class: 'inst-swatch', tabindex: '0', role: 'button' }, svg);
    el('title', {}, sw).textContent = 'Colour: click to choose';
    sw.addEventListener('click', () => $('mat-color').click());
    const rows = [['mat-rough', 'ROUGH', 'Roughness'], ['mat-metal', 'METAL', 'Metalness'], ['mat-coat', 'COAT', 'Clearcoat'], ['mat-trans', 'TRANS', 'Transmission']];
    const rings = rows.map(([id, label, title], i) => {
        const input = $(id);
        return ring(svg, { cx, cy, r: 46 + i * 15, a0: -80, a1: 80, min: 0, max: 1, get: () => Number(input.value), set: (v, f) => drive(input, v.toFixed(2), f), stops: [0, 0.5, 1], pull: 0.025, label, fmt: v => v.toFixed(2), title });
    });
    function draw() {
        const c = $('mat-color').value, rough = Number($('mat-rough').value), metal = Number($('mat-metal').value);
        hi.setAttribute('stop-color', metal > 0.5 ? c : '#ffffff');
        hi.setAttribute('stop-opacity', String(1 - rough * 0.8));
        mid.setAttribute('offset', String(0.08 + rough * 0.4)); mid.setAttribute('stop-color', c);
        lo.setAttribute('stop-color', c); lo.setAttribute('stop-opacity', '1');
        sw.style.filter = `brightness(${0.75 + (1 - metal) * 0.2})`;
        head.textContent = `MATERIAL · ${nameOf()}`;
        rings.forEach(r => r.draw());
    }
    for (const [id] of rows) $(id).addEventListener('input', draw);
    $('mat-color').addEventListener('input', draw);
    $('mat-color').addEventListener('change', draw);
    return { box, draw };
}

/**
 * Mounts the instruments in `view`. `icons` ({ lens, light, orbit } as SVG markup) draws the toggles as icon
 * buttons (the main app); without it they carry their names (Studio Lab). `nameOf()` is the material's name;
 * `picked()` says whether a body (or the sample) takes the material now.
 */
export function mountInstruments(view, $, { nameOf, picked, icons = null }) {
    icons = { lens: icon('inst-lens'), light: icon('inst-light'), orbit: icon('nav-turntable'), ...(icons ?? {}) };
    const dock = document.createElement('div');
    dock.className = 'inst-dock';
    const lens = lensDial($, icons?.orbit ?? null), light = lightBall($), mat = materialCard($, nameOf);
    dock.append(light.box, lens.box);
    view.append(mat.box, dock);
    const bar = view.querySelector('.studio-toolbar');
    const toggles = {};
    for (const [key, label, title, inst] of [['lens', 'LENS', 'Lens dial. Set the focal length and the exposure.', lens], ['light', 'LIGHT', 'Light ball. Aim the key light. Set its power and colour.', light]]) {
        const b = document.createElement('button');
        b.className = 'studio-action inst-toggle';
        b.dataset.inst = key;
        b.title = title;
        if (icons?.[key]) { b.innerHTML = icons[key]; b.setAttribute('aria-label', title.split('.')[0]); b.title = icons[`${key}Title`] ?? title; } else b.textContent = label;
        b.setAttribute('aria-pressed', 'false');
        b.onclick = () => { inst.box.hidden = !inst.box.hidden; b.setAttribute('aria-pressed', String(!inst.box.hidden)); if (!inst.box.hidden) { inst.draw(); pulse(inst.box, 'f-rise'); } };
        bar?.prepend(b);
        toggles[key] = b;
    }
    /** The material card follows the pick: shown while a body (or the sample) takes materials. */
    function sync() {
        const on = picked();
        if (on && mat.box.hidden) pulse(mat.box, 'f-rise');
        mat.box.hidden = !on;
        if (on) mat.draw();
    }
    return { sync, lens, light, mat, toggles };
}
