// A body of flat polygon faces, the browser's match for the desktop's w3d_polyhedron (w3d.hxx): the
// Blender bridge's Outbox sends plain meshes, which come in as faceted bodies. The numbers are the
// vertex count, the vertices (x, y, z), then each face as its corner count and corner indices.
import { numbered, oc } from './Kernel.js';

export function polyhedron(data) {
    const o = oc();
    if (!data?.length) throw new Error('the mesh is empty');
    const nv = data[0];
    if (data.length < 1 + 3 * nv) throw new Error('the mesh data does not add up');
    const pts = [];
    for (let i = 0; i < nv; i++) pts.push([data[1 + 3 * i], data[2 + 3 * i], data[3 + 3 * i]]);
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-9;
    const sew = new o.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
    let faces = 0;
    const polygon = ix => {
        const wire = new o.BRepBuilderAPI_MakeWire();
        ix.forEach((i, k) => wire.Add(new o.BRepBuilderAPI_MakeEdge(new o.gp_Pnt(...pts[i]), new o.gp_Pnt(...pts[ix[(k + 1) % ix.length]])).Edge()));
        if (!wire.IsDone()) return false;
        const mf = new o.BRepBuilderAPI_MakeFace(wire.Wire(), true);
        if (!mf.IsDone()) return false;
        sew.Add(mf.Face());
        faces++;
        return true;
    };
    for (let at = 1 + 3 * nv; at < data.length;) {
        const n = data[at++];
        if (n < 3 || at + n > data.length) throw new Error('the mesh data does not add up');
        const ix = [];
        for (let k = 0; k < n; k++) {
            const i = data[at + k];
            if (!(i >= 0 && i < nv)) throw new Error('a mesh face has a missing vertex');
            if (!ix.length || far(pts[ix.at(-1)], pts[i])) ix.push(i);
        }
        at += n;
        if (ix.length > 1 && !far(pts[ix[0]], pts[ix.at(-1)])) ix.pop();
        if (ix.length < 3 || polygon(ix)) continue;
        // Not flat: a fan of triangles.
        for (let k = 1; k + 1 < ix.length; k++) polygon([ix[0], ix[k], ix[k + 1]]);
    }
    if (!faces) throw new Error('the mesh has no faces');
    sew.Perform(new o.Message_ProgressRange());
    const sewn = sew.SewedShape();
    const shells = numbered(sewn, 'TopAbs_SHELL');
    if (shells.length === 1 && o.BRep_Tool.IsClosed(shells[0])) {
        const mk = new o.BRepBuilderAPI_MakeSolid(o.TopoDS.Shell(shells[0]));
        if (mk.IsDone()) {
            const solid = mk.Solid();
            o.BRepLib.OrientClosedSolid(solid);
            return solid;
        }
    }
    return sewn;
}
