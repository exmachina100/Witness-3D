/**
 * Non-proportional view (Alias-style): the picture is stretched on screen, horizontally (H) and
 * vertically (V) on their own, so a slight bump in a curve or a surface's highlight stands out.
 * The model is never changed. Keys: Ctrl+Alt + left drag stretches both (left-right = H, up-down
 * = V), + middle drag H only, + right drag V only, Ctrl+Alt+wheel V only, Ctrl+Alt+0 back to 1:1,
 * Ctrl+Alt+N toggles between 1:1 and the last ratio.
 */
export const NP_MIN = 1 / 16, NP_MAX = 16;
const clamp = s => Math.min(NP_MAX, Math.max(NP_MIN, s));
/** Pixels of drag for a doubling. */
export const NP_PX_PER_DOUBLE = 140;

export class NonProp {
  constructor() { this.h = 1; this.v = 1; this.last = null; }
  get on() { return Math.abs(this.h - 1) > 1e-6 || Math.abs(this.v - 1) > 1e-6; }
  /** A drag step of dx, dy screen pixels (y down). mode: 'both' | 'h' | 'v'. */
  drag(dx, dy, mode = 'both') {
    const k = Math.LN2 / NP_PX_PER_DOUBLE;
    if (mode !== 'v') this.h = clamp(this.h * Math.exp(dx * k));
    if (mode !== 'h') this.v = clamp(this.v * Math.exp(-dy * k));
  }
  /** A wheel turn (deltaY, down positive) stretches V: up stretches. */
  wheel(deltaY) { this.v = clamp(this.v * Math.exp(-Math.sign(deltaY) * Math.min(Math.abs(deltaY), 120) * 0.0025)); }
  /** Back to 1:1, keeping the ratio for toggle(). Returns the target. */
  reset() { if (this.on) this.last = { h: this.h, v: this.v }; return { h: 1, v: 1 }; }
  /** The other of 1:1 and the last ratio. */
  toggle() {
    if (this.on) return this.reset();
    return this.last ? { ...this.last } : { h: 1, v: 4 };
  }
  set(h, v) { this.h = clamp(h); this.v = clamp(v); }
  /** Chip text, e.g. "H 1 : V 4". */
  label() { return `H ${fmt(this.h)} : V ${fmt(this.v)}`; }
}
const fmt = s => (s >= 10 || Math.abs(s - Math.round(s)) < 0.05 ? String(Math.round(s)) : s.toFixed(s < 1 ? 2 : 1));
