import * as THREE from 'three';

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

const YELLOW = 0xffd400, HOVER = 0xfff3b0, WHITE = 0xf2f2f2;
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
        this.state = 'none'; // none | hover | dragging | command
        this.text = '';
        this.onChange = () => { };
        this.onStart = () => { };
        this.onEnd = () => { };
        this.onText = () => { };

        this.color = knob === 'ring' ? WHITE : YELLOW;
        this.mat = new THREE.MeshBasicMaterial({ color: this.color, depthTest: false, transparent: true });
        this.lineMat = new THREE.LineBasicMaterial({ color: this.color, depthTest: false, transparent: true });
        this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), this.lineMat);
        const shape = knob === 'square' ? new THREE.BoxGeometry(1.7, 1.7, 1.7) : knob === 'ring' ? new THREE.TorusGeometry(1.1, 0.28, 8, 28) : new THREE.SphereGeometry(1, 16, 12);
        this.knob = new THREE.Mesh(shape, this.mat);
        this.grip = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
        this.knob.add(this.grip);
        this.add(this.line, this.knob);
        // Physical feel (Focus layout): the dot swells under the pointer, gives when pressed, springs
        // back when let go and clicks like a detent where the value crosses zero (round becomes
        // chamfer) or lands on a Ctrl snap. A damped spring on the knob's size, stepped each frame.
        this._base = 1; this._s = 1; this._sv = 0; this._t = 0;
        this.knob.onBeforeRender = () => this._feelTick();
        this.line.renderOrder = this.knob.renderOrder = 20;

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
        const shown = Math.abs(value) < min ? (value < 0 ? -min : min) : value;
        this.knob.position.set(0, shown, 0);
        this._base = 4.5 * upp;
        this.knob.scale.setScalar(this._base * this._s);
        const pos = this.line.geometry.attributes.position;
        pos.setXYZ(1, 0, shown, 0);
        pos.needsUpdate = true;
        this.line.geometry.computeBoundingSphere();
    }

    /** A kick to the spring: a detent's click (positive) or a press (negative). */
    bump(v = 7) { if (MagnitudeGizmo.feel) this._sv += v; }

    _feelTick() {
        const now = performance.now(), dt = Math.min(0.033, (now - (this._t || now)) / 1000);
        this._t = now;
        if (!MagnitudeGizmo.feel) { if (this._s !== 1) { this._s = 1; this._sv = 0; this.knob.scale.setScalar(this._base); } return; }
        const firm = MagnitudeGizmo.style === 'firm';
        const target = this.busy ? (firm ? 0.9 : 0.84) : this.state === 'hover' ? (firm ? 1.18 : 1.32) : 1;
        if (Math.abs(this._s - target) < 1e-3 && Math.abs(this._sv) < 1e-2) return;
        // Underdamped (about 0.35 of critical), so a release overshoots once and settles.
        // Focus (soft) overshoots once; Classic (firm) is near critical, a click without the bounce.
        this._sv += (-(this._s - target) * 420 - this._sv * (firm ? 34 : 14)) * dt;
        this._s = Math.max(0.5, this._s + this._sv * dt);
        this.knob.scale.setScalar(this._base * this._s);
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
            this.mat.color.setHex(on ? HOVER : this.color);
            this.lineMat.color.setHex(on ? HOVER : this.color);
        }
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
        this.mat.color.setHex(this.color);
        this.lineMat.color.setHex(this.color);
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
