import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { roundPoint } from './app/roundPoints.js';

// Plasticity's distance handle: a thin line from the anchor out to a yellow dot. Behaviour follows
// Plasticity's manual ("move the yellow dot to set the distance") and its gizmo state machine as
// documented by the open-source 0.6.30 (src/command/AbstractGizmo.ts):
//   - hover the dot to highlight it, drag it to change the value;
//   - or start it from the keyboard (activate): the value then follows the cursor with no button
//     held, and a click sets it;
//   - while dragging or following, typing digits, '.', '-' (a trailing '-' negates) enters the value
//     exactly, Backspace edits, Enter keeps it, Escape puts the old value back;
//   - Ctrl while dragging snaps to `step`.
// The value is a signed distance along `direction` from the anchor.

// Plasticity's gizmo colours (open-source 0.6 GizmoMaterials: Tailwind yellow 300, hover yellow
// 200; the angle ring white). The shaft is a 2 px screen-space line, 3 px when hovered; the knob a
// round point with a thin dark rim, drawn by the GPU at any size without facets.
const YELLOW = 0xfde047, HOVER = 0xfef08a, WHITE = 0xf2f2f2, WHITE_HOVER = 0xffffff;
const KNOB_PX = { dot: 10, square: 8, ring: 12 }, SHAFT_PX = 2, SHAFT_HOVER_PX = 3;
const MIN_PX = 28; // the dot never sits closer than this to the anchor on screen, so it can be grabbed

export class MagnitudeGizmo extends THREE.Group {
    /**
     * `knob` is its look: Plasticity's yellow 'dot' (a distance), a yellow 'square' (a wall
     * thickness, as Pipe's) or a white 'ring' (an angle, as Pipe's).
     */
    constructor(camera, dom, { step = 0.5, label = '', knob = 'dot' } = {}) {
        super();
        this.camera = camera;
        this.dom = dom;
        this.step = step;
        this.label = label;
        this.value = 0;
        // Plasticity's Extrude handle keeps a fixed stretch of shaft (its minShaft) between the value
        // and the knob, so the knob stands clear of the face it pulls: `lead` is that stretch in
        // screen pixels (0: the knob sits at the value, never nearer the anchor than MIN_PX).
        this.lead = 0;
        this.state = 'none'; // none | hover | dragging | command
        this.text = '';
        this.onChange = () => { };
        this.onStart = () => { };
        this.onEnd = () => { };
        this.onText = () => { };

        this.color = knob === 'ring' ? WHITE : YELLOW;
        this.hoverColor = knob === 'ring' ? WHITE_HOVER : HOVER;
        this.knobPx = KNOB_PX[knob] ?? KNOB_PX.dot;
        this.mat = roundPoint(new THREE.PointsMaterial({ color: this.color, size: this.knobPx, sizeAttenuation: false, depthTest: false, transparent: true }),
            { shape: knob === 'square' ? 'square' : knob === 'ring' ? 'ring' : 'disc' });
        this.lineMat = new LineMaterial({ color: this.color, linewidth: SHAFT_PX, depthTest: false, transparent: true, alphaToCoverage: true });
        // A unit shaft up the local y axis, stretched to the knob each frame.
        this.line = new Line2(new LineGeometry().setPositions([0, 0, 0, 0, 1, 0]), this.lineMat);
        this.line.frustumCulled = false;
        this.line.raycast = () => { };
        // Plasticity's angle handle is the ring alone, with no shaft.
        this.line.visible = knob !== 'ring';
        this.knob = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), this.mat);
        this.knob.frustumCulled = false;
        // The sprite isn't what the pointer finds: the grip sphere (a few pixels wider) is.
        this.knob.raycast = () => { };
        this.grip = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
        this.knob.add(this.grip);
        this.add(this.line, this.knob);
        // Physical feel (Focus layout): the dot swells under the pointer, gives when pressed, springs
        // back when let go and clicks like a detent where the value crosses zero (round becomes
        // chamfer) or lands on a Ctrl snap. A damped spring on the knob's size, stepped each frame.
        this._base = 1; this._s = 1; this._sv = 0; this._t = 0;
        this.knob.onBeforeRender = () => this._feelTick();
        this.line.renderOrder = 20;
        this.knob.renderOrder = 21;

        this.raycaster = new THREE.Raycaster();
        this._down = this.pointerDown.bind(this);
        this._move = this.pointerMove.bind(this);
        this._up = this.pointerUp.bind(this);
        this._cancel = this.pointerCancel.bind(this);
        this._hover = this.hover.bind(this);
        this._leave = () => { if (this.state === 'hover') this.setHover(false); };
        this._blur = () => { if (this.busy) this.cancel(); };
        dom.addEventListener('pointerdown', this._down, true);
        dom.addEventListener('pointermove', this._hover);
        dom.addEventListener('pointerleave', this._leave);
    }

    dispose() {
        this.stopListening();
        this.dom.removeEventListener('pointerdown', this._down, true);
        this.dom.removeEventListener('pointermove', this._hover);
        this.dom.removeEventListener('pointerleave', this._leave);
        this.removeFromParent();
    }

    /** Anchor point and direction of positive values. */
    setFrame(origin, direction) {
        this.position.copy(origin);
        this.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
    }

    get direction() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion) }
    get busy() { return this.state === 'dragging' || this.state === 'command' }

    /** World units per screen pixel at the anchor. */
    unitsPerPixel() {
        const r = this.dom.getBoundingClientRect();
        if (this.camera.isOrthographicCamera) return (this.camera.top - this.camera.bottom) / this.camera.zoom / r.height;
        const d = this.camera.position.distanceTo(this.position);
        return 2 * d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / r.height;
    }

    /** Draw for the current value; call every frame so the dot keeps its screen size. */
    render(value = this.value) {
        this.value = value;
        const upp = this.unitsPerPixel();
        const min = MIN_PX * upp;
        const shown = this.lead > 0 ? value + this.lead * upp : Math.abs(value) < min ? (value < 0 ? -min : min) : value;
        this.knob.position.set(0, shown, 0);
        this._base = 4.5 * upp;
        this._scaleKnob();
        this.line.scale.set(1, shown, 1);
        const r = this.dom.getBoundingClientRect();
        if (r.width && r.height) this.lineMat.resolution.set(r.width, r.height);
    }

    /** The knob's pick sphere follows the spring; the drawn dot (a sprite in pixels) too. */
    _scaleKnob() {
        this.knob.scale.setScalar(this._base * this._s);
        this.mat.size = (this.knobPx + (this._lit ? 2 : 0)) * this._s;
    }

    /** A kick to the spring: a detent's click (positive) or a press (negative). */
    bump(v = 7) { if (MagnitudeGizmo.feel) this._sv += v; }

    _feelTick() {
        const now = performance.now(), dt = Math.min(0.033, (now - (this._t || now)) / 1000);
        this._t = now;
        if (!MagnitudeGizmo.feel) { if (this._s !== 1) { this._s = 1; this._sv = 0; this._scaleKnob(); } return; }
        const firm = MagnitudeGizmo.style === 'firm';
        const target = this.busy ? (firm ? 0.9 : 0.84) : this.state === 'hover' ? (firm ? 1.18 : 1.32) : 1;
        if (Math.abs(this._s - target) < 1e-3 && Math.abs(this._sv) < 1e-2) return;
        // Underdamped (about 0.35 of critical), so a release overshoots once and settles.
        // Focus (soft) overshoots once; Classic (firm) is near critical, a click without the bounce.
        this._sv += (-(this._s - target) * 420 - this._sv * (firm ? 34 : 14)) * dt;
        this._s = Math.max(0.5, this._s + this._sv * dt);
        this._scaleKnob();
    }

    ray(event) {
        const r = this.dom.getBoundingClientRect();
        this.raycaster.setFromCamera(new THREE.Vector2(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1), this.camera);
        return this.raycaster.ray;
    }

    /** Distance along the axis of the point nearest the pointer ray. */
    axisParam(ray) {
        const o = this.getWorldPosition(new THREE.Vector3()), d = this.direction;
        const w0 = o.clone().sub(ray.origin);
        const b = d.dot(ray.direction), dd = d.dot(w0), e = ray.direction.dot(w0);
        const denom = 1 - b * b;
        if (Math.abs(denom) < 1e-6) return null;
        return (b * e - dd) / denom;
    }

    over(event) {
        if (!this.visible) return false; // a hidden handle can't be grabbed
        this.updateMatrixWorld(true);
        if (event.pointerType !== 'touch') {
            this.ray(event);
            return this.raycaster.intersectObject(this.knob, true).length > 0;
        }
        const center = this.knob.getWorldPosition(new THREE.Vector3()).project(this.camera);
        if (center.z < -1 || center.z > 1) return false;
        const rect = this.dom.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        const x = rect.left + (center.x + 1) * rect.width / 2;
        const y = rect.top + (1 - center.y) * rect.height / 2;
        return Math.hypot(event.clientX - x, event.clientY - y) <= 18;
    }

    hover(event) {
        if (this.busy || !this.visible) return;
        this.setHover(event.pointerType !== 'touch' && this.over(event));
    }

    setHover(on) {
        if (on !== (this.state === 'hover')) {
            this.state = on ? 'hover' : 'none';
            this.paint(on);
        }
    }

    /** Plasticity's hover look: lighter, the shaft a pixel wider, the knob opaque and a little larger. */
    paint(lit) {
        this.mat.color.setHex(lit ? this.hoverColor : this.color);
        this.lineMat.color.setHex(lit ? this.hoverColor : this.color);
        this.lineMat.linewidth = lit ? SHAFT_HOVER_PX : SHAFT_PX;
        this._lit = lit;
        this._scaleKnob();
    }

    pointerDown(event) {
        if (event.button !== 0 || !this.visible || this.state === 'dragging') return;
        if (this.state === 'command') { event.stopPropagation(); event.preventDefault(); return; }
        if (!this.over(event)) return;
        event.stopPropagation();
        event.preventDefault();
        this.begin('dragging', event);
    }

    /** Start following the cursor from the keyboard (Plasticity's D, C and the like). */
    activate(lastEvent) {
        if (this.busy) this.finish();
        this.begin('command', lastEvent);
    }

    begin(state, event) {
        this.state = state;
        this.dragPointer = state === 'dragging' ? event.pointerId : null;
        this.text = '';
        this.original = this.value;
        const t = event ? this.axisParam(this.ray(event)) : null;
        this.grab = t === null ? null : t - this.value;
        this.onStart(state);
        window.addEventListener('pointermove', this._move);
        window.addEventListener('pointerup', this._up);
        window.addEventListener('pointercancel', this._cancel);
        window.addEventListener('blur', this._blur);
    }

    pointerMove(event) {
        if (!this.busy || this.text) return;
        if (this.state === 'dragging' && (event.pointerId !== this.dragPointer || event.buttons === 0)) return;
        const t = this.axisParam(this.ray(event));
        if (t === null) return;
        if (this.grab === null) this.grab = t - this.value;
        let v = t - this.grab;
        if (event.ctrlKey || event.metaKey) v = Math.round(v / this.step) * this.step;
        if (MagnitudeGizmo.feel && v !== this.value && ((v < 0) !== (this.value < 0) || ((event.ctrlKey || event.metaKey) && this.value !== this.original))) this.bump((v < 0) !== (this.value < 0) ? 9 : 4);
        this.render(v);
        this.onChange(v);
    }

    pointerUp(event) {
        if (event.button !== 0 || (this.state === 'dragging' && event.pointerId !== this.dragPointer)) return;
        if (this.state === 'dragging' || this.state === 'command') this.finish();
    }

    pointerCancel(event) {
        if (this.state === 'dragging' && event.pointerId === this.dragPointer) this.cancel();
    }

    cancel() {
        this.render(this.original);
        this.onChange(this.original);
        this.finish();
    }

    /** Keys while dragging or following. Returns true when the key was used. */
    key(event) {
        if (!this.busy) return false;
        if (event.key === 'Escape') { this.cancel(); return true; }
        if (event.key === 'Enter') {
            if (!this.parseInput || !this.text || this.parseInput(this.text) !== undefined) this.finish();
            return true;
        }
        const allowed = this.parseInput ? /^[0-9a-z.+'"*/() ,°−×÷-]$/i : /^[0-9.\-]$/;
        if (allowed.test(event.key)) this.text += event.key;
        else if (event.key === 'Backspace') this.text = this.text.slice(0, -1);
        else return false;
        this.onText(this.text);
        const v = (this.parseInput ?? typed)(this.text);
        if (v !== undefined) { this.render(v); this.onChange(v); }
        return true;
    }

    finish() {
        const was = this.state;
        this.stopListening();
        this.state = 'none';
        this.text = '';
        this.paint(false);
        if (was === 'dragging' || was === 'command') this.onEnd();
    }

    stopListening() {
        window.removeEventListener('pointermove', this._move);
        window.removeEventListener('pointerup', this._up);
        window.removeEventListener('pointercancel', this._cancel);
        window.removeEventListener('blur', this._blur);
    }
}

/** A typed value: a number, where a trailing '-' negates ("4-" is -4), as in Plasticity. */
/** Physical feel on or off for every dot (the app turns it on in the Focus layout, off with reduced motion). */
MagnitudeGizmo.feel = false;
/** 'soft' (Focus: swells and bounces) or 'firm' (Classic: smaller, no overshoot). */
MagnitudeGizmo.style = 'firm';

export function typed(text) {
    if (text === '' || text === '-' || text === '.') return undefined;
    const trailing = /^([0-9.]+)-$/.exec(text);
    const n = Number(trailing ? trailing[1] : text);
    if (Number.isNaN(n)) return undefined;
    return trailing ? -n : n;
}
