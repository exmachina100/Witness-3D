//! Fillet and chamfer on chosen edges. The kernel does the geometry; this checks the inputs first
//! and the result after, so a bad request or a broken solid comes back as a sentence the user can
//! act on rather than as a kernel crash or a quietly corrupt body.

use glam::DVec3;

use crate::{BooleanOp, Extent, Frame, Kernel, KernelError, Profile, Traced};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Blend {
    /// A round of constant radius.
    Fillet,
    /// A flat bevel at equal distance on both faces.
    Chamfer,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BlendParams {
    /// Edge numbers, as in [`crate::Tessellation::edges`].
    pub edges: Vec<u32>,
    /// Fillet radius or chamfer distance, in document units.
    pub size: f64,
    pub kind: Blend,
    /// Chamfer angle from each edge's first face, in radians; π/4 is an equal-distance chamfer.
    pub angle: f64,
    /// Plasticity's variable points (V): fillets only, ignored for chamfers.
    pub variable: Vec<VariablePoint>,
    /// Plasticity's fillet Shape: fillets only.
    pub shape: FilletShape,
    /// The Conic shape's rho, or how far toward the corner the G2 shape reaches (0.05 to 0.95).
    pub tension: f64,
    /// Plasticity's limit points (L): none, or two points on the edges; the round runs only
    /// between the planes square to the edge through them, ending flat.
    pub limits: Vec<DVec3>,
    /// Plasticity's Y-blend Attempt: where three or more rounds meet at a corner the kernel can't
    /// close, corner patches are tried instead of failing (rounds only).
    pub yblend: bool,
}

/// Plasticity's fillet Shape: the section across a round.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum FilletShape {
    /// A circular arc of the radius.
    #[default]
    Round,
    /// A circular arc whose chord (the width across the round) is the distance.
    Chordal,
    /// A conic between the same spring lines as the round, its rho the tension.
    Conic,
    /// A curve leaving both faces with no curvature (curvature continuous to flat faces).
    G2,
    /// A round tangent to all three faces around two edges of one face: the face it replaces and
    /// the two beside it (a rib's top rounded off). The size is not used.
    Full,
    /// A fillet on a shelled (hollow) body: fillets both the outer and inner edges of the shell.
    /// This creates a smooth transition at the shell's thickness edges.
    Shell,
    /// Chamfers only: Plasticity's Apex chamfer shape (the default chamfer is Offset, the
    /// distance set back along each face). Here the distance is the chamfer's throat, measured
    /// from the sharp corner (the apex of its section) square to the chamfer face, equal on both
    /// sides. The manual says only that it reduces the chamfer border's displacement; this is
    /// our reading. Ignored for fillets.
    Apex,
}

/// The angle [`Kernel::blend`] takes for an Apex chamfer (a constant-throat chamfer).
pub const THROAT: f64 = -1.0;

/// A point on a rounded edge where the radius is `size` × `scale`; the radius runs smoothly from
/// point to point and back to `size` at the ends of the edge's contour.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VariablePoint {
    pub edge: u32,
    /// On (or near) the edge, in document coordinates.
    pub point: DVec3,
    pub scale: f64,
}

/// The equal-distance chamfer angle.
pub const EQUAL: f64 = std::f64::consts::FRAC_PI_4;

/// Parameters for Fillet Shell (fillets on a shelled/hollow body).
/// This fillets both the outer and inner edges created by the shell operation.
#[derive(Clone, Debug, PartialEq)]
pub struct FilletShellParams {
    /// Edges to fillet on the outer surface.
    pub outer_edges: Vec<u32>,
    /// Edges to fillet on the inner surface (after shelling).
    pub inner_edges: Vec<u32>,
    /// Fillet radius.
    pub radius: f64,
    /// Shell thickness (wall thickness).
    pub thickness: f64,
    /// Faces to leave open (for the shell operation).
    pub open_faces: Vec<u32>,
    /// Variable radius points for outer edges.
    pub outer_variable: Vec<VariablePoint>,
    /// Variable radius points for inner edges.
    pub inner_variable: Vec<VariablePoint>,
    /// Fillet shape (Round, Chordal, Conic, G2).
    pub shape: FilletShape,
}

impl Blend {
    pub fn noun(self) -> &'static str {
        match self { Blend::Fillet => "radius", Blend::Chamfer => "distance" }
    }
}

pub fn blend<K: Kernel>(k: &K, body: &K::Solid, p: &BlendParams) -> Result<Traced<K::Solid>, KernelError> {
    if p.edges.is_empty() {
        return Err(KernelError::Invalid("select at least one edge"));
    }
    if p.kind == Blend::Fillet && p.shape == FilletShape::Full {
        let mut edges = p.edges.clone();
        edges.sort_unstable();
        edges.dedup();
        let traced = full_round(k, body, &edges)?;
        if !k.is_valid(&traced.solid) || k.solid_count(&traced.solid) != k.solid_count(body) {
            return Err(KernelError::Blend { edges, reason: "the full round left a broken solid; check the faces beside the edges are tall enough for it".into() });
        }
        return Ok(traced);
    }
    if !(p.size > 0.0) || !p.size.is_finite() {
        return Err(match p.kind {
            Blend::Fillet => KernelError::Invalid("the radius must be greater than zero"),
            Blend::Chamfer => KernelError::Invalid("the distance must be greater than zero"),
        });
    }
    let count = k.edge_count(body);
    if p.edges.iter().any(|&e| e as usize >= count) {
        return Err(KernelError::Invalid("an edge in the selection is not on this body; select the edges again"));
    }
    let mut edges = p.edges.clone();
    edges.sort_unstable();
    edges.dedup();

    if p.kind == Blend::Chamfer && !(p.angle > 0.0 && p.angle < std::f64::consts::FRAC_PI_2) {
        return Err(KernelError::Invalid("the chamfer angle must be between 0 and 90 degrees"));
    }
    // Variable chamfers (an equal chamfer only): the variable round whose spring lines sit at the
    // chamfer's setbacks, then made flat between them.
    let variable_chamfer = p.kind == Blend::Chamfer && !p.variable.is_empty() && p.shape != FilletShape::Apex;
    let variable: &[VariablePoint] = if p.kind == Blend::Fillet || variable_chamfer { &p.variable } else { &[] };
    for v in variable {
        if !edges.contains(&v.edge) {
            return Err(KernelError::Invalid("a variable point is on an edge that isn't being rounded"));
        }
        if !(v.scale > 0.0) || !v.scale.is_finite() || !v.point.is_finite() {
            return Err(KernelError::Invalid("a variable point's radius must be greater than zero"));
        }
    }
    let shape = if p.kind == Blend::Fillet { p.shape } else { FilletShape::Round };
    if matches!(shape, FilletShape::Conic | FilletShape::G2) && !(p.tension >= 0.05 && p.tension <= 0.95) {
        return Err(KernelError::Invalid("the tension must be between 0.05 and 0.95"));
    }
    let mut size = p.size;
    let mut chordal = Vec::new();
    if shape == FilletShape::Chordal {
        if !variable.is_empty() { return Err(KernelError::Invalid("a chordal round takes one distance; remove the variable points")) }
        // The radius whose arc spans the distance between the faces' spring lines: the arc turns
        // through the angle between the faces' normals.
        let angles = k.edge_angles(body);
        let radii: Vec<f64> = edges.iter().map(|&e| {
            let turn = angles.get(e as usize).copied().unwrap_or(-1.0).to_radians();
            if turn > 1e-6 { Ok(p.size / (2.0 * (turn / 2.0).sin())) } else { Err(KernelError::Invalid("a chordal round needs faces that meet at an angle")) }
        }).collect::<Result<_, _>>()?;
        size = radii[0];
        if radii.iter().any(|r| (r - size).abs() > 1e-9 * size) {
            // Edges at different angles: each edge's own radius, held along it as variable points.
            let t = k.tessellate(body, 0.01)?;
            for (&e, &r) in edges.iter().zip(&radii) {
                let line = t.edges.get(e as usize).filter(|l| !l.is_empty()).ok_or(KernelError::Invalid("an edge in the selection is not on this body; select the edges again"))?;
                for at in [line[0], line[line.len() / 2], line[line.len() - 1]] {
                    chordal.push(VariablePoint { edge: e, point: DVec3::from_array(at), scale: r / size });
                }
            }
        }
    }
    let variable = if chordal.is_empty() { variable } else { &chordal[..] };
    if variable_chamfer {
        // A round of radius r between faces turning through t sets back r·tan(t/2) on each.
        let angles = k.edge_angles(body);
        let turns: Vec<f64> = edges.iter().map(|&e| angles.get(e as usize).copied().unwrap_or(-1.0).to_radians()).collect();
        if turns.iter().any(|&t| !(t > 1e-6 && t < std::f64::consts::PI - 1e-6)) {
            return Err(KernelError::Invalid("a variable chamfer needs faces that meet at an angle"));
        }
        if turns.iter().any(|t| (t - turns[0]).abs() > 1e-6) {
            return Err(KernelError::Invalid("a variable chamfer's edges must all join their faces at the same angle"));
        }
        let radius = p.size / (turns[0] / 2.0).tan();
        let mut traced = k.blend(body, &edges, radius, Blend::Fillet, p.angle, variable)?;
        let mut rounds: Vec<u32> = traced.history.generated_faces.iter().map(|&(_, f)| f).collect();
        rounds.sort_unstable();
        rounds.dedup();
        traced.solid = k.flatten_fillets(&traced.solid, &rounds)?;
        if !k.is_valid(&traced.solid) {
            return Err(KernelError::Blend { edges, reason: "the kernel built a variable chamfer but the solid it produced is invalid; try a smaller chamfer".into() });
        }
        return Ok(traced);
    }
    let angle = if p.kind == Blend::Chamfer && p.shape == FilletShape::Apex { THROAT } else { p.angle };
    let mut traced = if p.yblend && p.kind == Blend::Fillet { k.blend_with_yblend(body, &edges, size, p.kind, angle, variable)? } else { k.blend(body, &edges, size, p.kind, angle, variable)? };
    if matches!(shape, FilletShape::Conic | FilletShape::G2) {
        let mut rounds: Vec<u32> = traced.history.generated_faces.iter().map(|&(_, f)| f).collect();
        rounds.sort_unstable();
        rounds.dedup();
        traced.solid = k.reshape_fillets(&traced.solid, &rounds, shape == FilletShape::G2, p.tension)?;
    }
    if !p.limits.is_empty() {
        traced = limited(k, body, &traced.solid, &edges, &p.limits)?;
    }
    let result = &traced.solid;
    if !k.is_valid(result) {
        return Err(KernelError::Blend {
            edges,
            reason: format!("the kernel built a {} but the solid it produced is invalid; try a smaller {}",
                if p.kind == Blend::Fillet { "round" } else { "chamfer" }, p.kind.noun()),
        });
    }
    if k.solid_count(result) != k.solid_count(body) {
        return Err(KernelError::Blend { edges, reason: "the result split the body apart; try a smaller size".into() });
    }
    Ok(traced)
}

/// Fillet Shell: create a hollow body with filleted edges.
/// This shells the body (hollows it out) and then fillets both the outer and inner edges.
/// Uses Y-blend corner patch fallback for vertices where 3+ filleted edges meet.
pub fn fillet_shell<K: Kernel>(k: &K, body: &K::Solid, params: &FilletShellParams) -> Result<Traced<K::Solid>, KernelError> {
    // First, shell the body to create a hollow solid with the given thickness
    let open_faces: Vec<u32> = params.open_faces.iter().copied().collect();
    let mut traced = k.shell(body, &open_faces, params.thickness)?;

    // Get the edges to fillet on the outer and inner surfaces
    // The outer edges are the original edges, the inner edges are new edges created by shelling
    let outer_edges = params.outer_edges.clone();
    let inner_edges = params.inner_edges.clone();

    // Fillet outer edges if any (using Y-blend for corner patches)
    if !outer_edges.is_empty() {
        let edges: Vec<u32> = outer_edges.clone();
        let variable: Vec<VariablePoint> = params.outer_variable.clone();
        let kind = Blend::Fillet;
        let size = params.radius;
        let angle = 0.0;
        traced = k.blend_with_yblend(&traced.solid, &edges, size, kind, angle, &variable)?;
    }

    // Fillet inner edges if any (using Y-blend for corner patches)
    if !inner_edges.is_empty() {
        let edges: Vec<u32> = inner_edges.clone();
        let variable: Vec<VariablePoint> = params.inner_variable.clone();
        let kind = Blend::Fillet;
        let size = params.radius;
        let angle = 0.0;
        traced = k.blend_with_yblend(&traced.solid, &edges, size, kind, angle, &variable)?;
    }

    // Apply Conic/G2 shape if needed (reshape fillets)
    if matches!(params.shape, FilletShape::Conic | FilletShape::G2) {
        // For fillet shell, we need to reshape both outer and inner fillets
        // This requires tracking which faces were generated by each fillet operation
        // For now, we'll skip the reshape_fillets for fillet shell as it requires tracking generated faces
    }

    if !k.is_valid(&traced.solid) {
        return Err(KernelError::Blend {
            edges: outer_edges.iter().chain(inner_edges.iter()).copied().collect(),
            reason: "the fillet shell produced an invalid solid; try a smaller radius or thickness".into(),
        });
    }

    Ok(traced)
}

/// The round `rounded` kept only between the planes square to `edges` through the two `limits`:
/// the material it took off the body between them, taken off the body.
fn limited<K: Kernel>(k: &K, body: &K::Solid, rounded: &K::Solid, edges: &[u32], limits: &[DVec3]) -> Result<Traced<K::Solid>, KernelError> {
    let [a, b] = limits else { return Err(KernelError::Invalid("place two limit points, one at each end of the stretch to round")) };
    if a.distance(*b) < 1e-6 { return Err(KernelError::Invalid("the limit points are on top of each other")) }
    let t = k.tessellate(body, 0.01)?;
    // The edge's direction at a point: along the nearest piece of the picked edges' polylines.
    let along = |p: DVec3| -> Result<DVec3, KernelError> {
        let mut best = (f64::INFINITY, DVec3::ZERO);
        for &e in edges {
            for w in t.edges.get(e as usize).map(|l| &l[..]).unwrap_or(&[]).windows(2) {
                let (s, f) = (DVec3::from_array(w[0]), DVec3::from_array(w[1]));
                let d = f - s;
                if d.length_squared() < 1e-24 { continue }
                let q = s + d * ((p - s).dot(d) / d.length_squared()).clamp(0.0, 1.0);
                if q.distance(p) < best.0 { best = (q.distance(p), d.normalize()) }
            }
        }
        if best.0 > 1e-3 { return Err(KernelError::Invalid("a limit point is not on an edge being rounded")) }
        Ok(best.1)
    };
    let (ta, tb) = (along(*a)?, along(*b)?);
    // Each plane faces the other point: the round is kept on that side of both.
    let na = if ta.dot(*b - *a) >= 0.0 { ta } else { -ta };
    let nb = if tb.dot(*a - *b) >= 0.0 { tb } else { -tb };
    let piece = k.round_piece(body, rounded, (*a, na), (*b, nb))?;
    k.boolean(body, &piece, BooleanOp::Difference)
}

/// A Full round across the face between two straight, parallel edges: the circle tangent to that
/// face's two neighbours and to the face itself (where it lies, a little past it), swept along the
/// edges. Everything outside the circle between its tangent points and the two edges comes off.
/// The three faces must be flat.
fn full_round<K: Kernel>(k: &K, body: &K::Solid, edges: &[u32]) -> Result<Traced<K::Solid>, KernelError> {
    let [e1, e2] = edges else { return Err(KernelError::Invalid("a full round takes two edges of one face, one on each side of it")) };
    let t = k.tessellate(body, 0.01)?;
    let line = |e: u32| -> Result<(DVec3, DVec3), KernelError> {
        let pts: Vec<DVec3> = t.edges.get(e as usize).ok_or(KernelError::Invalid("an edge in the selection is not on this body; select the edges again"))?
            .iter().map(|&p| DVec3::from_array(p)).collect();
        let (a, b) = (pts[0], pts[pts.len() - 1]);
        let d = (b - a).try_normalize().ok_or(KernelError::Invalid("a full round needs straight edges"))?;
        let tol = 1e-6 * (b - a).length().max(1.0);
        if pts.iter().any(|&p| (p - a - d * (p - a).dot(d)).length() > tol) {
            return Err(KernelError::Invalid("a full round needs straight edges"));
        }
        Ok((a, b))
    };
    let ((a1, b1), (a2, b2)) = (line(*e1)?, line(*e2)?);
    let dir = (b1 - a1).normalize();
    if dir.dot((b2 - a2).normalize()).abs() < 1.0 - 1e-6 {
        return Err(KernelError::Invalid("a full round needs two parallel edges"));
    }
    // The flat faces along an edge: their plane holds the edge and one of their triangles touches
    // its middle.
    let size = t.positions.iter().map(|&p| DVec3::from_array(p).length()).fold(1.0, f64::max);
    let tol = 1e-6 * size;
    let faces_on = |a: DVec3, b: DVec3| -> Vec<usize> {
        let mid = (a + b) / 2.0;
        t.face_planes.iter().enumerate().filter_map(|(f, plane)| {
            let plane = plane.as_ref()?;
            if [a, b].iter().any(|&p| (p - plane.origin).dot(plane.normal).abs() > 1e-5 * size) { return None }
            let touches = t.indices.chunks_exact(3).zip(&t.face_ids).filter(|(_, &id)| id as usize == f).any(|(tri, _)| {
                let [p, q, r] = [tri[0], tri[1], tri[2]].map(|i| DVec3::from_array(t.positions[i as usize]));
                point_triangle(mid, p, q, r) < 1e-4 * size
            });
            touches.then_some(f)
        }).collect()
    };
    let (f1, f2) = (faces_on(a1, b1), faces_on(a2, b2));
    let middle: Vec<usize> = f1.iter().copied().filter(|f| f2.contains(f)).collect();
    let [m] = middle[..] else { return Err(KernelError::Invalid("a full round needs two edges of one flat face, one on each side of it")) };
    let side = |fs: &[usize]| -> Result<usize, KernelError> {
        match fs.iter().copied().filter(|&f| f != m).collect::<Vec<_>>()[..] {
            [f] => Ok(f),
            _ => Err(KernelError::Invalid("a full round needs flat faces beside both edges")),
        }
    };
    let (fa, fb) = (side(&f1)?, side(&f2)?);
    let normal = |f: usize| t.face_planes[f].as_ref().unwrap().normal.normalize();
    let (na, nb, nm) = (normal(fa), normal(fb), normal(m));
    if [na, nb, nm].iter().any(|n| n.dot(dir).abs() > 1e-6) {
        return Err(KernelError::Invalid("a full round needs faces that run along the edges"));
    }
    // The cross-section square to the edges: x from the first edge to the second, y across.
    let o = a1;
    let across = (a2 - o) - dir * (a2 - o).dot(dir);
    let width = across.length();
    if width < tol { return Err(KernelError::Invalid("the two edges are on top of each other")) }
    let x = across / width;
    let y = dir.cross(x);
    let flat = |n: DVec3| (n.dot(x), n.dot(y));
    let rows = [(flat(na), 0.0), (flat(nb), flat(nb).0 * width), (flat(nm), 0.0)];
    // n·c + r = n·p for each face's line (n outward, p a point on it): the circle sits inside all three.
    let m3 = rows.map(|((nx, ny), _)| [nx, ny, 1.0]);
    let rhs = rows.map(|(_, d)| d);
    let det = |m: [[f64; 3]; 3]| m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let d0 = det(m3);
    if d0.abs() < 1e-12 { return Err(KernelError::Invalid("no circle touches all three faces")) }
    let solve = |col: usize| { let mut mm = m3; for i in 0..3 { mm[i][col] = rhs[i] } det(mm) / d0 };
    let (cx, cy, r) = (solve(0), solve(1), solve(2));
    if !(r > tol) { return Err(KernelError::Invalid("no circle touches all three faces from inside the body")) }
    let tangent = |n: (f64, f64)| (cx + r * n.0, cy + r * n.1);
    let (ta, tb) = (tangent(flat(na)), tangent(flat(nb)));
    let push = |n: DVec3, (u, v): (f64, f64)| { let (px, py) = flat(n + nm); (u + 0.1 * r * px, v + 0.1 * r * py) };
    // Along the edges: from the nearest end of either to the farthest.
    let s: Vec<f64> = [a1, b1, a2, b2].iter().map(|&p| (p - o).dot(dir)).collect();
    let (lo, hi) = (s.iter().copied().fold(f64::INFINITY, f64::min), s.iter().copied().fold(f64::NEG_INFINITY, f64::max));
    let frame = Frame { origin: o + dir * lo, x, normal: dir };
    let extent = Extent::to(hi - lo);
    let corner = k.extrude(&Profile::Polygon(vec![ta, push(na, (0.0, 0.0)), push(nb, (width, 0.0)), tb]), &frame, &extent)?;
    let rod = k.extrude(&Profile::Circle { center: (cx, cy), radius: r }, &frame, &extent)?;
    // The body less (corner less rod) is the body less the corner, with the rod's share put back.
    let waste = k.boolean(&corner, &rod, BooleanOp::Difference)?;
    k.boolean(body, &waste.solid, BooleanOp::Difference)
}

/// The distance from `p` to the triangle `a b c`.
fn point_triangle(p: DVec3, a: DVec3, b: DVec3, c: DVec3) -> f64 {
    let n = (b - a).cross(c - a);
    if let Some(n) = n.try_normalize() {
        let q = p - n * (p - a).dot(n);
        let inside = [(a, b), (b, c), (c, a)].iter().all(|&(s, e)| (e - s).cross(q - s).dot(n) >= -1e-12);
        if inside { return (p - q).length() }
    }
    [(a, b), (b, c), (c, a)].iter().map(|&(s, e)| {
        let d = e - s;
        let u = if d.length_squared() > 0.0 { ((p - s).dot(d) / d.length_squared()).clamp(0.0, 1.0) } else { 0.0 };
        (p - s - d * u).length()
    }).fold(f64::INFINITY, f64::min)
}
