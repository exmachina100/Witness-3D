// Previous view (the Focus layout's nav bar, after Alias's and Rhino's "previous view"): the camera
// is sampled each frame, and once it has rested for a moment in a new place, the place it left is
// kept on a short stack. Going back pops that stack without recording the return as a new step.
//
// A view is { position: [x,y,z], target: [x,y,z], up: [x,y,z], zoom }.

const REST_MS = 350, LIMIT = 30;

/** Whether two views are the same place, near enough: within 0.1% of the viewing distance. */
export function sameView(a, b) {
    if (!a || !b) return false;
    const dist = Math.hypot(...a.position.map((v, i) => v - a.target[i])) || 1;
    const near = (p, q, tol) => p.every((v, i) => Math.abs(v - q[i]) <= tol);
    return near(a.position, b.position, dist * 1e-3) && near(a.target, b.target, dist * 1e-3)
        && near(a.up, b.up, 1e-3) && Math.abs((a.zoom ?? 1) - (b.zoom ?? 1)) <= 1e-3 * (a.zoom ?? 1);
}

export class ViewHistory {
    constructor({ restMs = REST_MS, limit = LIMIT } = {}) {
        this.restMs = restMs;
        this.limit = limit;
        this.stack = [];
        this.settled = null;   // the last view the camera rested in
        this.sample = null;    // the view seen on the last frame
        this.movedAt = 0;
        this.skip = false;     // the next rest is a return from back(): don't record it
    }

    /** Call every frame with the camera's view and the time; records a step when the camera rests. */
    note(v, now) {
        if (!this.settled) { this.settled = v; this.sample = v; return; }
        if (!sameView(v, this.sample)) { this.sample = v; this.movedAt = now; return; }
        if (now - this.movedAt < this.restMs || sameView(v, this.settled)) return;
        if (!this.skip) {
            this.stack.push(this.settled);
            if (this.stack.length > this.limit) this.stack.shift();
        }
        this.skip = false;
        this.settled = v;
    }

    get canGoBack() { return this.stack.length > 0; }

    /** The view to go back to, or null; the move there is not recorded as a step. */
    back() {
        const v = this.stack.pop();
        if (!v) return null;
        this.skip = true;
        return v;
    }
}
