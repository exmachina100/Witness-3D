// Align and Distribute for bodies (ours, beyond Plasticity): each body moves along one axis so the
// boxes round them line up, or stand with equal gaps. Pure: boxes in, one offset for each body out.
// Boxes are { id, min: [x, y, z], max: [x, y, z] } in the user's axes (x right, y back, z up).

export const ALIGN_AXES = ['x', 'y', 'z'];
export const ALIGN_WHERE = ['min', 'center', 'max'];
const mid = (b, k) => (b.min[k] + b.max[k]) / 2;
const along = (k, d) => { const o = [0, 0, 0]; o[k] = d; return o; };

/**
 * Align: every box's low side, middle or high side on `axis` goes to that of the box round all of
 * them. Returns [{ id, offset }] for the bodies that move.
 */
export function alignOffsets(boxes, axis, where) {
    const k = ALIGN_AXES.indexOf(axis);
    if (k < 0 || !ALIGN_WHERE.includes(where)) throw new Error('align takes an axis (x, y, z) and min, center or max');
    if (boxes.length < 2) throw new Error('select two or more bodies to align');
    const lo = Math.min(...boxes.map(b => b.min[k])), hi = Math.max(...boxes.map(b => b.max[k]));
    const target = where === 'min' ? lo : where === 'max' ? hi : (lo + hi) / 2;
    const at = b => (where === 'min' ? b.min[k] : where === 'max' ? b.max[k] : mid(b, k));
    return boxes.map(b => ({ id: b.id, offset: along(k, target - at(b)) })).filter(m => Math.abs(m.offset[k]) > 1e-9);
}

/**
 * Distribute: the first and last box on `axis` stay; the others move so the gaps between
 * neighbours are equal (the boxes overlap equally when they do not fit). Needs three or more.
 */
export function distributeOffsets(boxes, axis) {
    const k = ALIGN_AXES.indexOf(axis);
    if (k < 0) throw new Error('distribute takes an axis: x, y or z');
    if (boxes.length < 3) throw new Error('select three or more bodies to distribute');
    const order = [...boxes].sort((a, b) => mid(a, k) - mid(b, k));
    const span = order.at(-1).max[k] - order[0].min[k], sizes = order.reduce((s, b) => s + (b.max[k] - b.min[k]), 0);
    const gap = (span - sizes) / (order.length - 1);
    const out = [];
    let at = order[0].max[k] + gap;
    for (const b of order.slice(1, -1)) {
        const d = at - b.min[k];
        if (Math.abs(d) > 1e-9) out.push({ id: b.id, offset: along(k, d) });
        at += (b.max[k] - b.min[k]) + gap;
    }
    return out;
}

/** The box round a body's mesh `positions` (model axes, y up) in the user's axes. */
export function userBox(id, positions) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
        const p = [positions[i], 0 - positions[i + 2], positions[i + 1]];
        for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
    }
    return { id, min, max };
}
