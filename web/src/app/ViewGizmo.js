// The navigator in the viewport's top right, after Plasticity's (and Blender's) navigation gizmo:
// coloured balls for the axes turn with the camera; click one to look along it (click the one you
// already face to turn round), click a small dot between them for an edge or corner (isometric)
// view, drag anywhere on the gizmo to orbit. Under it, buttons that drag to
// zoom or pan, and buttons that switch perspective and orthographic, frame the selection, and go
// home. Plain SVG and DOM, so it costs no second WebGL context.
//
// Axes are the user's: x right, y back, z up. The viewport's world has y up, so user y is world −z.

import * as THREE from 'three';
import { icon } from './icons.js';

const SIZE = 96, R = 34, BALL = 9, SPOT = 3.2;
const AXES = [
    { name: 'x', world: [1, 0, 0], view: ['right', 'left'] },
    { name: 'y', world: [0, 0, -1], view: ['back', 'front'] },
    { name: 'z', world: [0, 1, 0], view: ['top', 'bottom'] },
];

// Plasticity's View Cube also has its edges and corners to click: an edge looks from between two
// faces, a corner is an isometric view. On the ball they are small dots between the axis balls,
// in world directions: twelve for the edges, eight for the corners.
const SPOTS = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const n = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (n >= 2) SPOTS.push({ dir: [x, y, z], kind: n === 3 ? 's-corner' : 's-edge' });
}

export class ViewGizmo {
    /**
     * `host` is the element to fill. `on` has view(name), orbit(dx, dy) in radians, pan(dx, dy) and
     * zoom(dy) in pixels, ortho(), focus() and home(); optionally prev() and more(button) for the Focus
     * layout's extra buttons.
     */
    constructor(host, on) {
        this.on = on;
        host.innerHTML = `
          <div class="nav-ball" data-id="nav-ball" title="Drag to orbit. Click an axis, or a dot between the axes, to look from there.">
            <svg viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" aria-label="View orientation">
              <circle class="nav-bg" cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R + BALL + 2}"/>
              <circle class="nav-ring" cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}"/>
              <g data-id="nav-axes"></g>
            </svg>
          </div>
          <div class="nav-buttons">
            <button data-nav="zoom" title="Drag up or down to zoom (wheel, Ctrl+middle-drag)">${icon('nav-zoom')}</button>
            <button data-nav="pan" title="Drag to pan (right-drag)">${icon('nav-pan')}</button>
            <button data-nav="ortho" aria-pressed="false" title="Perspective or orthographic (Numpad 5)">${icon('nav-persp')}</button>
            <button data-nav="focus" title="Frame the selection, or everything (/)">${icon('nav-focus')}</button>
            <button data-nav="home" title="Home view: the standard isometric view (or right-click the cube)">${icon('nav-home')}</button>
            <button class="nav-x" data-nav="prev" disabled title="Previous view: back to where the camera rested before">${icon('nav-prev')}</button>
            <button class="nav-x" data-nav="more" aria-haspopup="menu" aria-expanded="false" title="More views: turntable, twist, saved views, plane from view, squish">${icon('nav-more')}</button>
          </div>`;
        this.axesEl = host.querySelector('[data-id="nav-axes"]');
        this.ball = host.querySelector('[data-id="nav-ball"]');
        this.orthoBtn = host.querySelector('[data-nav="ortho"]');
        this.facing = null;
        this.last = '';

        // Drag on the ball orbits; a press that doesn't move is a click on whatever ball is under it.
        this.dragFrom(this.ball, (dx, dy) => this.on.orbit(-dx * 0.012, -dy * 0.012), (e, moved) => {
            if (moved) return;
            const spot = e.target.closest('[data-dir]');
            if (spot) return this.on.viewDir?.(spot.dataset.dir.split(',').map(Number));
            const hit = e.target.closest('[data-view]');
            if (hit) this.on.view(hit.dataset.view === this.facing ? opposite(hit.dataset.view) : hit.dataset.view);
        });
        this.dragFrom(host.querySelector('[data-nav="zoom"]'), (dx, dy) => this.on.zoom(dy));
        this.dragFrom(host.querySelector('[data-nav="pan"]'), (dx, dy) => this.on.pan(dx, dy));
        this.orthoBtn.onclick = () => this.on.ortho();
        host.querySelector('[data-nav="focus"]').onclick = () => this.on.focus();
        host.querySelector('[data-nav="home"]').onclick = () => this.on.home();
        // The Focus layout's extras (hidden in Classic): previous view and the "more" dropdown.
        this.prevBtn = host.querySelector('[data-nav="prev"]');
        this.prevBtn.onclick = () => this.on.prev?.();
        const more = host.querySelector('[data-nav="more"]');
        more.onclick = () => this.on.more?.(more);
        // Plasticity 2026.2: right-clicking the view cube opens a menu: a pad of 90° turns that work
        // from any view, then Home and the six named views with their keys, Focus, and a
        // construction plane facing the view.
        this.menu = document.createElement('div');
        this.menu.className = 'pmenu nav-menu';
        this.menu.dataset.id = 'nav-menu';
        this.menu.setAttribute('role', 'menu');
        this.menu.hidden = true;
        this.menu.innerHTML = navMenuHtml();
        (host.ownerDocument?.body ?? host).appendChild(this.menu);
        for (const b of this.menu.querySelectorAll('button')) {
            b.onmousedown = ev => ev.preventDefault();
            b.onclick = () => {
                this.closeMenu();
                const { turn, view } = b.dataset;
                if (turn) this.on.turn?.(turn);
                else if (view === 'home') this.on.home();
                else if (view === 'focus') this.on.focus();
                else if (view === 'plane') this.on.planeFromView?.();
                else if (view) this.on.view(view, { exact: true });
            };
        }
        host.addEventListener('contextmenu', e => { e.preventDefault(); this.openMenu(e.clientX, e.clientY); });
        host.ownerDocument?.addEventListener('pointerdown', e => { if (!this.menu.hidden && !this.menu.contains(e.target)) this.closeMenu(); }, true);
        host.ownerDocument?.addEventListener('keydown', e => { if (e.key === 'Escape' && !this.menu.hidden) { e.stopPropagation(); this.closeMenu(); } }, true);
    }

    /** Show the right-click menu by the pointer, kept on screen. */
    openMenu(x, y) {
        const m = this.menu, win = m.ownerDocument.defaultView;
        m.hidden = false;
        const w = m.offsetWidth, h = m.offsetHeight;
        m.style.left = `${Math.max(4, Math.min(x - w, win.innerWidth - w - 4))}px`;
        m.style.top = `${Math.max(4, Math.min(y, win.innerHeight - h - 4))}px`;
    }
    closeMenu() { this.menu.hidden = true; }

    /** Pointer drags on `el` call `move(dx, dy)` per step and `end(event, moved)` on release. */
    dragFrom(el, move, end) {
        el.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            el.setPointerCapture(e.pointerId);
            let x = e.clientX, y = e.clientY, moved = false;
            const onMove = m => {
                const dx = m.clientX - x, dy = m.clientY - y;
                if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 3) return;
                moved = true;
                x = m.clientX; y = m.clientY;
                move(dx, dy);
            };
            const onUp = u => {
                el.removeEventListener('pointermove', onMove);
                el.removeEventListener('pointerup', onUp);
                el.removeEventListener('pointercancel', onUp);
                end?.(e, moved);
                void u;
            };
            el.addEventListener('pointermove', onMove);
            el.addEventListener('pointerup', onUp);
            el.addEventListener('pointercancel', onUp);
        });
    }

    /** Turn the balls to match `camera`; cheap enough for every frame, and skipped when unchanged. */
    update(camera, ortho) {
        const q = camera.quaternion.clone().invert();
        const key = q.toArray().map(v => v.toFixed(4)).join() + ortho;
        if (key === this.last) return;
        this.last = key;
        this.orthoBtn.setAttribute('aria-pressed', ortho);
        this.orthoBtn.innerHTML = icon(ortho ? 'nav-ortho' : 'nav-persp');

        const c = SIZE / 2, balls = [];
        let best = -2;
        this.facing = null;
        for (const a of AXES) {
            for (const sign of [1, -1]) {
                const v = new THREE.Vector3(...a.world).multiplyScalar(sign).applyQuaternion(q);
                // Facing the viewer: the axis points out of the screen.
                if (v.z > best) { best = v.z; this.facing = a.view[sign > 0 ? 0 : 1]; }
                balls.push({ a, sign, x: c + v.x * R, y: c - v.y * R, z: v.z });
            }
        }
        balls.sort((p, r) => p.z - r.z);
        // The edge and corner dots on the near side, where no axis ball covers them.
        const spots = SPOTS.map(sp => {
            const v = new THREE.Vector3(...sp.dir).normalize().applyQuaternion(q);
            return { ...sp, x: c + v.x * R, y: c - v.y * R, z: v.z };
        }).filter(sp => sp.z > 0.12 && !balls.some(b => Math.hypot(b.x - sp.x, b.y - sp.y) < BALL))
            .map(sp => `<g class="nav-spot ${sp.kind}" data-dir="${sp.dir.join()}"><title>${sp.kind === 's-corner' ? 'ISOMETRIC VIEW' : 'EDGE VIEW'}</title><circle class="nav-spot-hit" cx="${sp.x.toFixed(1)}" cy="${sp.y.toFixed(1)}" r="${SPOT + 3}"/><circle class="nav-spot-dot" cx="${sp.x.toFixed(1)}" cy="${sp.y.toFixed(1)}" r="${sp.kind === 's-corner' ? SPOT : SPOT - 0.8}"/></g>`).join('');
        this.axesEl.innerHTML = spots + balls.map(({ a, sign, x, y, z }) => {
            const view = a.view[sign > 0 ? 0 : 1];
            const dim = z < -0.2 ? ' far' : '';
            if (sign > 0) {
                return `<line class="nav-line ${a.name}${dim}" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`
                    + `<g class="nav-axis ${a.name}${dim}" data-view="${view}"><title>${view.toUpperCase()} VIEW</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${BALL}"/>`
                    + `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}">${a.name.toUpperCase()}</text></g>`;
            }
            return `<g class="nav-axis neg ${a.name}${dim}" data-view="${view}"><title>${view.toUpperCase()} VIEW</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${BALL - 2}"/></g>`;
        }).join('');
    }
}

// The 3×3 pad: roll at the top corners, turns over the top/bottom and to the sides, and a half
// turn in the middle. Bottom corners are empty, as in Plasticity's pad (centre and bottom corners
// inferred from the 2026.2 video, which only shows the arrows).
const PAD = [
    ['roll-ccw', 'Roll 90° anticlockwise', 'nav-roll-ccw'], ['up', 'Turn 90° up, over the top', 'nav-turn-up'], ['roll-cw', 'Roll 90° clockwise', 'nav-roll-cw'],
    ['left', 'Turn 90° left', 'nav-turn-left'], ['flip', 'Turn 180° to the other side', 'nav-flip'], ['right', 'Turn 90° right', 'nav-turn-right'],
    null, ['down', 'Turn 90° down, under the bottom', 'nav-turn-down'], null,
];
export const NAV_MENU_VIEWS = [
    ['home', 'Home view', 'Home'],
    ['front', 'Front view', 'Numpad 1'], ['back', 'Back view', 'Ctrl+Numpad 1'],
    ['left', 'Left view', 'Ctrl+Numpad 3'], ['right', 'Right view', 'Numpad 3'],
    ['top', 'Top view', 'Numpad 7'], ['bottom', 'Bottom view', 'Ctrl+Numpad 7'],
    ['focus', 'Focus', '/'],
    ['plane', 'Plane from view', 'Ctrl+Space'],
];
function navMenuHtml() {
    const pad = PAD.map(p => p
        ? `<button role="menuitem" data-turn="${p[0]}" aria-label="${p[1]}" title="${p[1]}">${icon(p[2])}</button>`
        : '<span></span>').join('');
    // Every row leads with its icon, as the Focus nav menu's rows do.
    const VIEW_ICONS = { home: 'nav-home', front: 'face-front', back: 'face-back', left: 'face-left', right: 'face-right', top: 'face-top', bottom: 'face-bottom', focus: 'nav-focus', plane: 'plane-view' };
    const rows = NAV_MENU_VIEWS.map(([id, label, key]) => `<button role="menuitem" data-view="${id}">${icon(VIEW_ICONS[id] ?? '')}<span>${label.toUpperCase()}</span><kbd>${key}</kbd></button>`);
    rows.splice(7, 0, '<hr>');
    return `<div class="nav-pad" role="group" aria-label="Turn the view">${pad}</div><hr>${rows.join('')}`;
}

/**
 * A 90° step of the pad as a rotation of the camera about its target: `{ axis, angle }`, with axis
 * one of the camera's own `right`, `up` or `back` (target to camera) vectors. The camera's offset
 * and its up vector both turn by it, so the step works from any view, not only the named ones.
 */
export function quarterTurn(kind, { right, up, back }) {
    const h = Math.PI / 2;
    switch (kind) {
        case 'left': return { axis: up, angle: -h };       // the camera swings to the model's left side
        case 'right': return { axis: up, angle: h };
        case 'up': return { axis: right, angle: -h };      // over the top: we look down on what faced us
        case 'down': return { axis: right, angle: h };
        case 'roll-cw': return { axis: back, angle: h };   // the model turns clockwise on screen
        case 'roll-ccw': return { axis: back, angle: -h };
        case 'flip': return { axis: up, angle: Math.PI };
        default: return null;
    }
}

const opposite = v => ({ right: 'left', left: 'right', back: 'front', front: 'back', top: 'bottom', bottom: 'top' })[v];
