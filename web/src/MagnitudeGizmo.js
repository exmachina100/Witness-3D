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

const YELLOW = 0xffd400, HOVER = 0xfff3b0, WHITE = 0xf2f2f2, RING = 0xd9d9d9, RING_HOVER = 0xffffff;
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
        // Physical feel (Focus layout only; Classic keeps Plasticity's plain dot, which only lightens on hover): the dot swells under the pointer, gives when pressed, springs
        // back when let go and clicks like a detent where the value crosses zero (round becomes
        // chamfer) or lands on a Ctrl snap. A damped spring on the knob's size, stepped each frame.
        this._base = 1; this._s = 1; this._sv = 0; this._t = 0;
        this.knob.onBeforeRender = () => this._feelTick();
        this.line.renderOrder = this.knob.renderOrder = 20;
        // Plasticity's axis helper: while the dot is dragged (or follows the cursor), a long thin
        // line through the anchor shows the axis the value is measured along.
        this.guideMat = new THREE.LineBasicMaterial({ color: this.color, depthTest: false, transparent: true, opacity: 0.45 });
        this.guide = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 1, 0)]), this.guideMat);
        this.guide.renderOrder = 19;
        this.guide.visible = false;
        this.add(this.guide);
        this.ring = null;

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
    get busy() { return this.state === 'dragging' || this.state === 'command' || this.state === 'angle' }

    /**
     * Plasticity's fillet angle handle: a small white ring round the dot, shown once the dot has a
     * value; dragging round it turns the chamfer angle (degrees, 1 to 89; Ctrl in 5° steps).
     * `onAngle(deg)` gets each new angle; `angle` is where it starts.
     */
    enableAngle(angle, onAngle) {
        this.angle = angle;
        this.onAngle = onAngle;
        if (this.ring) return;
        this.ringMat = new THREE.MeshBasicMaterial({ color: RING, depthTest: false, transparent: true });
        this.ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.16, 6, 48), this.ringMat);
        this.ringGrip = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.75, 6, 24), new THREE.MeshBasicMaterial({ visible: false }));
        this.ring.add(this.ringGrip);
        this.ring.renderOrder = 21;
        this.add(this.ring);
    }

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
        this.guide.visible = this.state === 'dragging' || this.state === 'command';
        if (this.guide.visible) {
            const g = this.guide.geometry.attributes.position, far = 4000 * upp;
            g.setXYZ(0, 0, -far, 0);
            g.setXYZ(1, 0, far, 0);
            g.needsUpdate = true;
            this.guide.geometry.computeBoundingSphere();
        }
        if (this.ring) {
            this.ring.visible = value !== 0 && this.visible;
            this.ring.position.copy(this.knob.position);
            this.ring.scale.setScalar(this._base);
            // Facing the camera, whatever way the axis points.
            this.updateMatrixWorld(true);
            this.ring.quaternion.copy(this.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.camera.quaternion));
        }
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

    /** Whether the pointer is on the angle ring (and not on the dot inside it). */
    overRing(event) {
        if (!this.ring?.visible || !this.visible || event.pointerType === 'touch') return false;
        this.updateMatrixWorld(true);
        this.ray(event);
        return this.raycaster.intersectObject(this.ringGrip, false).length > 0;
    }

    hover(event) {
        if (this.busy || !this.visible) return;
        const dot = event.pointerType !== 'touch' && this.over(event);
        this.setHover(dot);
        if (this.ring) this.ringMat.color.setHex(!dot && this.overRing(event) ? RING_HOVER : RING);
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
        if (!this.over(event)) {
            if (!this.overRing(event)) return;
            event.stopPropagation();
            event.preventDefault();
            return this.beginAngle(event);
        }
        event.stopPropagation();
        event.preventDefault();
        this.begin('dragging', event);
    }

    /** The ring's centre on screen, in client pixels. */
    ringCentre() {
        const c = this.knob.getWorldPosition(new THREE.Vector3()).project(this.camera);
        const r = this.dom.getBoundingClientRect();
        return { x: r.left + (c.x + 1) * r.width / 2, y: r.top + (1 - c.y) * r.height / 2 };
    }

    beginAngle(event) {
        this.state = 'angle';
        this.dragPointer = event.pointerId;
        this.angleFrom = this.angle;
        const c = this.ringCentre();
        this.turnFrom = Math.atan2(event.clientY - c.y, event.clientX - c.x);
        this.ringMat.color.setHex(RING_HOVER);
        this.onStart('angle');
        window.addEventListener('pointermove', this._move);
        window.addEventListener('pointerup', this._up);
        window.addEventListener('pointercancel', this._cancel);
        window.addEventListener('blur', this._blur);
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
        if (this.state === 'angle') {
            if (event.pointerId !== this.dragPointer || event.buttons === 0) return;
            const c = this.ringCentre();
            let turn = (Math.atan2(event.clientY - c.y, event.clientX - c.x) - this.turnFrom) * 180 / Math.PI;
            turn = ((turn + 540) % 360) - 180;
            let a = this.angleFrom - turn;
            if (event.ctrlKey || event.metaKey) a = Math.round(a / 5) * 5;
            a = Math.min(89, Math.max(1, a));
            if (a !== this.angle) { this.angle = a; this.onAngle?.(a); }
            return;
        }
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
        if (event.button !== 0 || ((this.state === 'dragging' || this.state === 'angle') && event.pointerId !== this.dragPointer)) return;
        if (this.busy) this.finish();
    }

    pointerCancel(event) {
        if ((this.state === 'dragging' || this.state === 'angle') && event.pointerId === this.dragPointer) this.cancel();
    }

    cancel() {
        if (this.state === 'angle') {
            this.angle = this.angleFrom;
            this.onAngle?.(this.angleFrom);
            return this.finish();
        }
        this.render(this.original);
        this.onChange(this.original);
        this.finish();
    }

    /** Keys while dragging or following. Returns true when the key was used. */
    key(event) {
        if (!this.busy) return false;
        if (event.key === 'Escape') { this.cancel(); return true; }
        if (this.state === 'angle') { if (event.key === 'Enter') this.finish(); return event.key === 'Enter'; }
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
        this.guide.visible = false;
        if (this.ring) this.ringMat.color.setHex(RING);
        if (was === 'dragging' || was === 'command' || was === 'angle') this.onEnd(was);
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
