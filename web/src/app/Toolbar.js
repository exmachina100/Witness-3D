// The tool rail, grouped the way Plasticity's manual groups its tools: one button per family (Curves
// and Lines, Circles, Arcs, …) showing the variant used last. Pressing a button and dragging onto a
// variant in the strip that opens beside it runs that variant on release; a plain click runs the
// family's last-used tool; right-click or the corner mark opens the strip too. The choice is
// remembered on this browser.

/**
 * The families, top to bottom, in the order of Plasticity's own tool rail (its 2025.1 workspace
 * overview: Line, Curve, Circle, Polygon, Spiral, Rectangle, Bridge Curve, Trim, Arc, Sphere, Box,
 * Cylinder; read from the icons, so the order is inferred), with this app's Measurement tools
 * last. Families with variants show the corner mark, as Plasticity's do. The common commands live
 * on the Command Bar at the bottom (App.js `BAR`); every other command is reached the way
 * Plasticity reaches it, by its key, the F palette or Shift+F suggestions. `items` are command ids;
 * the first is the default face.
 */
export const FAMILIES = [
    { id: 'line', label: 'LINE', items: ['line'] },
    { id: 'curve', label: 'CURVES', items: ['spline', 'cv', 'insert-knot'] },
    { id: 'circle', label: 'CIRCLES', items: ['circle', 'circle2', 'circle3', 'tangent-circle', 'ellipse', 'ellipse3'] },
    { id: 'polygon', label: 'POLYGON', items: ['polygon'] },
    { id: 'spiral', label: 'SPIRAL', items: ['spiral'] },
    { id: 'rect', label: 'RECTANGLES', items: ['rect', 'center-rect', 'rect3', 'slot'] },
    { id: 'bridge', label: 'BRIDGE CURVE', items: ['bridge'] },
    { id: 'trim', label: 'TRIM', items: ['trim', 'split'] },
    { id: 'arc', label: 'ARCS', items: ['arc3', 'arc', 'tangent-arc'] },
    { id: 'sphere', label: 'SPHERE', items: ['sphere'] },
    { id: 'box', label: 'BOXES', items: ['box', 'center-box', 'box3'] },
    { id: 'cylinder', label: 'CYLINDER', items: ['cylinder'] },
    { id: 'measure', label: 'MEASUREMENT', items: ['measure-distance', 'measure-radius', 'measure-continuity', 'view-curvature'] },
    // Not Plasticity's: the AI surfacing tools (LABS, docs/ai-roadmap.md), last on the rail.
    { id: 'labs', label: 'LABS', items: ['seam-check', 'surface-check', 'seam-solver', 'g3-blend', 'class-a-fit', 'patch-layout', 'heal-slivers', 'quality-gate', 'rib', 'boss', 'labs-agent'] },
];

const HOLD_MS = 350;
const memory = {
    get(k) { try { return localStorage.getItem(`w3d.toolbar.${k}`) } catch { return null } },
    set(k, v) { try { localStorage.setItem(`w3d.toolbar.${k}`, v) } catch { /* private window: forget */ } },
};

/**
 * The rail's grip, as the handle at the top of Plasticity's tool rail: drag it to move the rail
 * about the viewport (kept on this browser), double-click to put it back.
 */
function placeRail(nav, pos) {
    nav.style.left = pos ? `${pos[0]}px` : '';
    nav.style.top = pos ? `${pos[1]}px` : '';
}

export class Toolbar {
    /**
     * `nav` is the element to fill; `host` holds the floating strip. `meta(id)` gives { name, key, icon }
     * for a command, and `run(id)` starts it.
     */
    grip(nav) {
        const grip = nav.querySelector('.grip');
        try { const saved = JSON.parse(memory.get('pos')); if (Array.isArray(saved)) placeRail(nav, saved); } catch { /* none kept */ }
        grip.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault();
            const box = nav.offsetParent?.getBoundingClientRect(), x0 = nav.offsetLeft - e.clientX, y0 = nav.offsetTop - e.clientY;
            if (!box) return;
            let pos = null;
            const move = m => {
                pos = [Math.max(0, Math.min(box.width - nav.offsetWidth, x0 + m.clientX)), Math.max(0, Math.min(box.height - 40, y0 + m.clientY))].map(Math.round);
                placeRail(nav, pos);
            };
            addEventListener('pointermove', move);
            addEventListener('pointerup', () => { removeEventListener('pointermove', move); if (pos) memory.set('pos', JSON.stringify(pos)); }, { once: true });
        });
        grip.addEventListener('dblclick', () => { placeRail(nav, null); memory.set('pos', ''); });
    }

    constructor(nav, host, meta, run) {
        this.meta = meta;
        this.run = run;
        this.face = {};
        for (const f of FAMILIES) {
            const saved = memory.get(f.id);
            this.face[f.id] = f.items.includes(saved) ? saved : f.items[0];
        }
        nav.innerHTML = `<div class="grip" title="Drag to move the tool rail · double-click: back to its place"></div>`
            + FAMILIES.map(f => `<div class="family${f.items.length > 1 ? ' multi' : ''}" data-family="${f.id}">`
            + `<button class="tool" data-face aria-pressed="false"></button>`
            + '</div>').join('');
        this.grip(nav);
        this.strip = document.createElement('div');
        this.strip.className = 'flyout';
        this.strip.setAttribute('role', 'menu');
        this.strip.hidden = true;
        host.append(this.strip);
        this.nav = nav;
        for (const f of FAMILIES) this.paint(f.id);

        for (const el of nav.querySelectorAll('.family')) {
            const fam = FAMILIES.find(f => f.id === el.dataset.family), face = el.querySelector('[data-face]');
            let timer = null, held = false;
            // Press and hold (or press and drag off the button) opens the strip; releasing over one of
            // its variants runs it, as Plasticity's tool buttons do.
            face.addEventListener('pointerdown', e => {
                if (e.button !== 0 || fam.items.length < 2) return;
                held = false;
                const openNow = () => { if (held) return; clearTimeout(timer); held = true; this.open(fam, el); this.dragging = true; };
                timer = setTimeout(openNow, HOLD_MS);
                const away = m => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 6) { removeEventListener('pointermove', away); openNow(); } };
                addEventListener('pointermove', away);
                addEventListener('pointerup', u => {
                    clearTimeout(timer);
                    removeEventListener('pointermove', away);
                    if (!this.dragging) return;
                    this.dragging = false;
                    const b = document.elementFromPoint(u.clientX, u.clientY)?.closest?.('[data-pick]');
                    if (b && this.strip.contains(b)) { this.close(); this.pick(fam.id, b.dataset.pick); }
                }, { once: true });
            });
            face.addEventListener('click', e => { if (held) { e.preventDefault(); held = false; return; } this.close(); this.run(this.face[fam.id]); });
            face.addEventListener('contextmenu', e => { if (fam.items.length < 2) return; e.preventDefault(); this.open(fam, el); });
            el.querySelector('[data-more]')?.addEventListener('click', () => this.strip.hidden || this.openFor !== fam.id ? this.open(fam, el) : this.close());
        }
        this.strip.addEventListener('click', e => {
            const b = e.target.closest('[data-pick]');
            if (!b) return;
            const fam = FAMILIES.find(f => f.id === this.openFor);
            this.close();
            this.pick(fam.id, b.dataset.pick);
        });
        addEventListener('pointerdown', e => { if (!this.strip.hidden && !this.strip.contains(e.target) && !e.target.closest?.('[data-more]')) this.close(); }, true);
        addEventListener('keydown', e => { if (e.key === 'Escape' && !this.strip.hidden) { e.stopPropagation(); this.close(); } }, true);
    }

    /** Draw every family's button again (after the keymap changes, so tooltips show the new keys). */
    repaint() { for (const f of FAMILIES) this.paint(f.id); }

    /** Draw a family's button from its current face. */
    paint(famId) {
        const id = this.face[famId], m = this.meta(id), fam = FAMILIES.find(f => f.id === famId);
        const face = this.nav.querySelector(`[data-family="${famId}"] [data-face]`);
        face.dataset.tool = id;
        face.setAttribute('aria-label', m.name);
        face.title = `${m.name}${m.key ? ` (${m.key})` : ''}${fam.items.length > 1 ? ' · right-click or hold for more' : ''}`;
        face.innerHTML = `${m.icon}${m.key ? `<kbd>${m.key}</kbd>` : ''}<span class="lbl">${m.name}</span>`;
    }

    /** Make `id` the face of family `famId` and run it. */
    pick(famId, id) {
        this.face[famId] = id;
        memory.set(famId, id);
        this.paint(famId);
        this.run(id);
    }

    open(fam, el) {
        this.openFor = fam.id;
        this.strip.innerHTML = `<div class="flyout-title">${fam.label}</div>` + fam.items.map(id => {
            const m = this.meta(id);
            return `<button role="menuitem" data-pick="${id}" aria-current="${id === this.face[fam.id]}">${m.icon}<span>${m.name}</span><kbd>${m.key ?? ''}</kbd></button>`;
        }).join('');
        const r = el.getBoundingClientRect();
        this.strip.hidden = false;
        const w = this.strip.offsetWidth;
        const h = this.strip.offsetHeight;
        // In the Focus layout's dock the rail lies flat along the bottom: the strip opens above it.
        const flat = !!this.nav.closest('.fdock');
        this.strip.style.left = `${Math.max(8, Math.min(flat ? r.left : r.right + 4, innerWidth - w - 8))}px`;
        this.strip.style.top = `${Math.max(8, flat ? r.top - h - 8 : Math.min(r.top, innerHeight - h - 8))}px`;
        el.querySelector('[data-more]')?.setAttribute('aria-expanded', 'true');
        this.strip.querySelector('[aria-current="true"]')?.focus();
    }

    close() {
        this.strip.hidden = true;
        for (const b of this.nav.querySelectorAll('[data-more]')) b.setAttribute('aria-expanded', 'false');
        this.openFor = null;
    }

    /** Light up the family of the running command (whichever way it was started), and make it the face. */
    setActive(id) {
        for (const f of FAMILIES) {
            const on = !!id && f.items.includes(id);
            if (on && this.face[f.id] !== id) { this.face[f.id] = id; memory.set(f.id, id); this.paint(f.id); }
            this.nav.querySelector(`[data-family="${f.id}"] [data-face]`).setAttribute('aria-pressed', on);
        }
    }
}
