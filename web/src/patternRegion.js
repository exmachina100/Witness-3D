// A flat face (or a closed curve) as the 2D region a pattern fills: its plane frame, the outline
// and the holes as closed polygons in that frame. Pure; shared by both builds.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** A plane's frame: x and y across it, with the normal (the same x the face outline tools use). */
export function planeFrame(origin, normal) {
    const n = unit(normal);
    const x = unit(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]));
    return { origin: [...origin], x, y: cross(n, x), normal: n };
}
export const toPlane = (f, p) => { const d = sub(p, f.origin); return [dot(d, f.x), dot(d, f.y)]; };
export const fromPlane = (f, [u, v], h = 0) => [0, 1, 2].map(k => f.origin[k] + f.x[k] * u + f.y[k] * v + f.normal[k] * h);

const area2 = poly => { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]; return a; };

/** Open 2D polylines chained end to end into closed loops (ends within `join`). */
export function chainLoops(lines, join) {
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= join;
    const left = lines.filter(l => l.length >= 2).map(l => l.slice()), loops = [];
    while (left.length) {
        let run = left.shift();
        if (near(run[0], run[run.length - 1]) && run.length > 2) { loops.push(run.slice(0, -1)); continue; }
        for (let grew = true; grew;) {
            grew = false;
            for (let i = 0; i < left.length; i++) {
                const l = left[i], end = run[run.length - 1];
                if (near(end, l[0])) run = run.concat(l.slice(1));
                else if (near(end, l[l.length - 1])) run = run.concat(l.slice(0, -1).reverse());
                else continue;
                left.splice(i, 1); grew = true;
                break;
            }
            if (near(run[0], run[run.length - 1]) && run.length > 2) break;
        }
        if (near(run[0], run[run.length - 1]) && run.length > 3) loops.push(run.slice(0, -1));
    }
    return loops;
}

/**
 * The region of a flat face: `edges` are the face's own edges as flat [x,y,z,...] polylines.
 * Returns { frame, outer, holes, width, height } or throws with a plain reason.
 */
export function faceRegion(edges, plane) {
    const frame = planeFrame(plane.origin, plane.normal);
    const lines = edges.map(e => { const pts = []; for (let i = 0; i + 2 < e.length; i += 3) pts.push(toPlane(frame, [e[i], e[i + 1], e[i + 2]])); return pts; });
    const size = Math.max(1e-6, ...lines.flat(2).map(Math.abs));
    const loops = chainLoops(lines, 1e-3 * size);
    if (!loops.length) throw new Error("the face's edges don't close into an outline");
    const areas = loops.map(l => Math.abs(area2(l)));
    const k = areas.indexOf(Math.max(...areas));
    return regionOf(frame, loops[k], loops.filter((_, i) => i !== k));
}

/** The region inside a closed outline given as 3D points on a plane. */
export function outlineRegion(points, plane) {
    const frame = planeFrame(plane.origin, plane.normal);
    let outer = points.map(p => toPlane(frame, p));
    if (outer.length > 2 && Math.hypot(outer[0][0] - outer[outer.length - 1][0], outer[0][1] - outer[outer.length - 1][1]) < 1e-9) outer = outer.slice(0, -1);
    if (outer.length < 3) throw new Error('that outline is not closed');
    return regionOf(frame, outer, []);
}

function regionOf(frame, outer, holes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { frame, outer, holes, width: x1 - x0, height: y1 - y0, centre: [(x0 + x1) / 2, (y0 + y1) / 2] };
}

/** A pattern's cells as drawn curves on the region's plane (true circles where the cell is one). */
export function cellCurves(region, cells) {
    const { origin, x, normal } = region.frame;
    return cells.map(c => c.circle
        ? { origin: [...origin], x: [...x], normal: [...normal], kind: 'circle', center: [c.circle.c[0], c.circle.c[1]], radius: c.circle.r }
        : { origin: [...origin], x: [...x], normal: [...normal], kind: 'polyline', points: c.pts.map(q => [q[0], q[1]]), closed: true });
}
