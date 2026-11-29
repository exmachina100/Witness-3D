/**
 * Scrubbing a command dialog's number fields, as Plasticity's fields do: press on a field and drag
 * left or right to change its value (the cursor shows ◁‖▷ while over it); a click without a drag
 * puts the caret in the field for typing. Shift drags finely, Ctrl coarsely (our own choice).
 */

/** Pixels of drag for one step of the field. */
export const PX_PER_STEP = 4;

/** Decimals that `step` needs, so scrubbed values stay as tidy as typed ones. */
function decimals(step) {
    const s = String(step);
    if (s.includes('e-')) return Number(s.split('e-')[1]);
    return s.includes('.') ? s.split('.')[1].length : 0;
}

/**
 * The value after dragging `dx` pixels from `start`: whole steps of `step` (a tenth of a step with
 * `fine`, ten steps with `coarse`), held between `min` and `max` when those are numbers.
 */
export function scrubValue(start, dx, { step = 1, min = -Infinity, max = Infinity, fine = false, coarse = false } = {}) {
    const unit = (Number(step) > 0 ? Number(step) : 1) * (fine ? 0.1 : coarse ? 10 : 1);
    const steps = Math.trunc(dx / PX_PER_STEP);
    const v = Math.min(max, Math.max(min, (Number(start) || 0) + steps * unit));
    return Number(v.toFixed(Math.min(10, decimals(unit) + 1)));
}

/** Whether a number field inside `root` matching `scope` takes scrubbing. */
// Length and angle fields are text fields that read and write millimetres and degrees (unitField in
// App.js), so they scrub in those too.
const scrubbable = (el, scope) => el instanceof HTMLInputElement && (el.type === 'number' || !!el.dataset.unit) && !el.disabled && !el.readOnly && !!el.closest(scope);

/**
 * Start scrubbing on the number fields under `root` that sit inside `scope` (a selector). Calls
 * the field's own input listeners while dragging and its change listeners when let go.
 */
export function scrubFields(root, scope) {
    root.addEventListener('pointerdown', e => {
        const input = e.target;
        if (e.button !== 0 || !scrubbable(input, scope) || document.activeElement === input) return;
        e.preventDefault();
        const x0 = e.clientX, start = Number(input.value) || 0;
        const limit = a => (input[a] === '' ? undefined : Number(input[a]));
        let moved = false;
        input.setPointerCapture?.(e.pointerId);
        const move = m => {
            const dx = m.clientX - x0;
            if (!moved && Math.abs(dx) < 3) return;
            if (!moved) { moved = true; input.classList.add('scrubbing'); }
            const v = scrubValue(start, dx, { step: input.step === 'any' ? 1 : Number(input.step) || 1, min: limit('min') ?? -Infinity, max: limit('max') ?? Infinity, fine: m.shiftKey, coarse: m.ctrlKey || m.metaKey });
            if (String(v) !== input.value) { input.value = String(v); input.dispatchEvent(new Event('input', { bubbles: true })); }
        };
        const up = () => {
            input.removeEventListener('pointermove', move);
            input.removeEventListener('pointerup', up);
            input.removeEventListener('pointercancel', up);
            input.classList.remove('scrubbing');
            if (moved) input.dispatchEvent(new Event('change', { bubbles: true }));
            else { input.focus(); input.select(); }
        };
        input.addEventListener('pointermove', move);
        input.addEventListener('pointerup', up);
        input.addEventListener('pointercancel', up);
    });
}
