// The wall rules for LABS Rib and Boss (partFeatures.js builds the shapes). No kernel here, so the
// shared UI and the desktop bundle can read the rules.

/** The rules, as fractions of the nominal wall, unless told otherwise. */
export const PART_RULES = {
    rib_ratio: 0.6,          // rib thickness at its root ÷ wall (sink marks start above this)
    rib_height_ratio: 3,     // tallest rib ÷ wall
    draft_deg: 1,
    boss_wall_ratio: 0.6,    // boss wall ÷ wall
    min_tip_mm: 0.4,         // thinnest a drafted rib or boss wall may get at its top
};

/** A rib for a wall: { thickness, max_height } (mm). */
export function ribSize(wall, rules = {}) {
    const r = { ...PART_RULES, ...rules };
    if (!(wall > 0)) throw new Error('the wall thickness must be above 0');
    return { thickness: wall * r.rib_ratio, max_height: wall * r.rib_height_ratio };
}

/** A screw boss for a hole and a wall: { hole, outer, wall } diameters and wall at the root (mm). */
export function bossSize(hole, wall, rules = {}) {
    const r = { ...PART_RULES, ...rules };
    if (!(hole > 0) || !(wall > 0)) throw new Error('the hole and the wall must be above 0');
    const w = wall * r.boss_wall_ratio;
    return { hole, outer: hole + 2 * w, wall: w };
}

/** The width at the top of a drafted feature `height` tall that is `root` wide at its root. */
export function tipWidth(root, height, draftDeg) { return root - 2 * height * Math.tan(draftDeg * Math.PI / 180); }
