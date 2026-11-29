// Fillet's Conic Tension as Plasticity shows it (Shape Conic first, Tension 0.50, no Round of its
// own; Basics of Plasticity 01:02). Our reading (inferred): Tension 0.5 is the plain circular round;
// below it the section flattens toward rho 0.05, above it pulls into the corner toward rho 0.95,
// passing through the circle's rho on a square edge (√2 − 1) at 0.5. Pure, shared by both builds.

/** The circle's rho on a square edge: the conic through the same spring lines that is a circle. */
export const CIRCLE_RHO = Math.SQRT2 - 1;

/**
 * The request shape for a Conic fillet at tension `t` (0.05 to 0.95): `{ shape: 'round' }` at 0.5,
 * otherwise `{ shape: 'conic', tension: rho }`.
 */
export function conicTension(t) {
    const x = Math.min(0.95, Math.max(0.05, t));
    if (Math.abs(x - 0.5) < 1e-9) return { shape: 'round', tension: 0.5 };
    const rho = x < 0.5 ? 0.05 + (x - 0.05) / 0.45 * (CIRCLE_RHO - 0.05) : CIRCLE_RHO + (x - 0.5) / 0.45 * (0.95 - CIRCLE_RHO);
    return { shape: 'conic', tension: rho };
}
