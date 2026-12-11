//! OpenCascade backend, through the opencascade-rs bindings (LGPL-2.1 OCCT underneath).

use std::collections::HashMap;
use std::path::Path as FilePath;

use glam::DVec3;
use opencascade::primitives::{BooleanKind, Edge, Face, Shape, ShapeHistory, ShapeType, Wire};

#[cfg(feature = "rhino")]
use uuid;

use crate::{Blend, BooleanOp, Material, CombTooth, DeformOptions, DrawnLine, Extent, FaceRebuild, FaceSurface, Frame, History, Kernel, KernelError, Motion, Path, Plane, Profile, RebuiltFace, Segment, SheetExtension, SheetLimit, Tessellation, Traced, SubdCage, SubdivOptions, SubdivResult};

pub struct Occt;

fn failed(e: impl std::fmt::Debug) -> KernelError { KernelError::Failed(format!("{e:?}")) }

/// The edge's sample points, plus a key that is the same whichever face it was reached through.
/// opencascade-rs hides the TopoDS handle, so geometry stands in for identity.
fn edge_points(edge: &Edge) -> (Vec<[f64; 3]>, String) {
    let pts: Vec<[f64; 3]> = edge.approximation_segments().map(|p| p.to_array()).collect();
    let mut key: Vec<String> = pts.iter().map(|p| format!("{:.5},{:.5},{:.5}", p[0], p[1], p[2])).collect();
    key.sort();
    (pts, key.join("|"))
}

/// The surface normal at each of a face mesh's points, turned to agree with its triangles (which
/// face out of the solid): the kernel's normals ignore a face's placement and may face inward on a
/// reversed face. Falls back to the triangles' own (area-weighted) normals where it gives none.
fn surface_normals(face: &Face, mesh: &opencascade::mesh::Mesh) -> Vec<[f64; 3]> {
    let n = mesh.vertices.len();
    let mut flat = vec![glam::DVec3::ZERO; n];
    for t in mesh.indices.chunks_exact(3) {
        let [a, b, c] = [t[0], t[1], t[2]].map(|i| mesh.vertices[i]);
        let w = (b - a).cross(c - a);
        for &i in t { flat[i] += w }
    }
    // Points the face has more than once sit on a collapsed edge (a sphere's or a corner blend's
    // pole), where the surface has no normal of its own: there it is the surface's a hair's
    // breadth inside the face, toward the points round the pole.
    let mut at: HashMap<[i64; 3], Vec<usize>> = HashMap::new();
    for (i, v) in mesh.vertices.iter().enumerate() {
        at.entry((*v * 1e7).round().as_i64vec3().to_array()).or_default().push(i);
    }
    let mut pole = vec![None; n];
    for same in at.values().filter(|s| s.len() > 1) {
        let fan = same.iter().map(|&i| flat[i]).sum::<glam::DVec3>();
        let p = mesh.vertices[same[0]];
        let round: Vec<glam::DVec3> = mesh.indices.chunks_exact(3).filter(|t| t.iter().any(|i| same.contains(i)))
            .flat_map(|t| t.iter().filter(|i| !same.contains(i)).map(|&i| mesh.vertices[i])).collect();
        if round.is_empty() { continue }
        let toward = round.iter().sum::<glam::DVec3>() / round.len() as f64;
        let s = face.normal_at(p + (toward - p) * 1e-4).normalize_or_zero();
        let s = if s.dot(fan) < 0.0 { -s } else { s };
        let s = if s == glam::DVec3::ZERO { fan.normalize_or_zero() } else { s };
        for &i in same { pole[i] = Some(s) }
    }
    let given = mesh.normals.len() == n;
    // One sign for the whole face: the kernel's normals all turn the same way.
    let sign = if given && (0..n).map(|i| mesh.normals[i].dot(flat[i])).sum::<f64>() < 0.0 { -1.0 } else { 1.0 };
    (0..n).map(|i| {
        let f = flat[i].normalize_or_zero();
        if let Some(fan) = pole[i] { return fan.to_array() }
        let k = if given { (mesh.normals[i] * sign).normalize_or_zero() } else { f };
        // A normal far from the triangles' (a moved face whose placement the kernel left out)
        // is not trusted.
        (if k.dot(f) > 0.7 || f == glam::DVec3::ZERO { k } else { f }).to_array()
    }).collect()
}

/// The face's plane if every triangle faces the same way. Triangle winding already accounts for
/// the face's orientation in the solid, so the normal points out of the body.
fn plane_of(mesh: &opencascade::mesh::Mesh) -> Option<Plane> {
    let normals: Vec<DVec3> = mesh.indices.chunks_exact(3).filter_map(|t| {
        let [a, b, c] = [t[0], t[1], t[2]].map(|i| mesh.vertices[i]);
        (b - a).cross(c - a).try_normalize()
    }).collect();
    let normal = *normals.first()?;
    if normals.iter().any(|n| n.dot(normal) < 1.0 - 1e-9) { return None }
    let origin = mesh.vertices.iter().copied().sum::<DVec3>() / mesh.vertices.len() as f64;
    Some(Plane { origin, normal })
}

/// A profile as the numbers the shim reads (vendor/opencascade-sys/include/w3d.hxx).
fn section(profile: &Profile, frame: &Frame) -> Result<Vec<f64>, KernelError> {
    Ok(match profile {
        Profile::Circle { center, radius } => {
            if *radius <= 0.0 { return Err(KernelError::Invalid("radius must be positive")) }
            let c = frame.point(*center);
            vec![1.0, c.x, c.y, c.z, frame.normal.x, frame.normal.y, frame.normal.z, *radius]
        }
        Profile::Polygon(pts) => {
            if pts.len() < 3 { return Err(KernelError::Invalid("a polygon needs three corners")) }
            let mut v = vec![0.0, pts.len() as f64];
            for p in pts { v.extend(frame.point(*p).to_array()) }
            v
        }
        Profile::Spline(pts) => {
            if pts.len() < 3 { return Err(KernelError::Invalid("a closed curve needs three points")) }
            let mut v = vec![3.0, pts.len() as f64, 1.0];
            for p in pts { v.extend(frame.point(*p).to_array()) }
            v
        }
        Profile::Cv(pts) => {
            if pts.len() < 3 { return Err(KernelError::Invalid("a closed curve needs three control points")) }
            let mut v = vec![8.0, pts.len() as f64, 1.0];
            for p in pts { v.extend(frame.point(*p).to_array()) }
            v
        }
        Profile::Nurbs { degree, poles, weights, knots } => {
            let poles: Vec<DVec3> = poles.iter().map(|p| frame.point(*p)).collect();
            let pieces = split_at_corners(*degree, &poles, weights, knots);
            if pieces.len() > 1 { path_numbers(&Path::Contour(pieces))? }
            else { path_numbers(&Path::Nurbs { degree: *degree, poles, weights: weights.clone(), knots: knots.clone() })? }
        }
        Profile::Ellipse { center, major, minor } => {
            let (c, m) = (frame.point(*center), frame.point(*major) - frame.origin);
            ellipse_numbers(c, frame.normal, m, *minor)?
        }
        Profile::Contour(segments) => {
            let path = |pts: &Vec<(f64, f64)>| pts.iter().map(|p| frame.point(*p)).collect::<Vec<_>>();
            path_numbers(&Path::Contour(segments.iter().map(|s| match s {
                Segment::Line(pts) => Path::Polyline { points: path(pts), closed: false },
                Segment::Spline(pts) => Path::Spline { points: path(pts), closed: false },
                Segment::Arc(a, b, c) => Path::Arc { start: frame.point(*a), mid: frame.point(*b), end: frame.point(*c) },
            }).collect()))?
        }
    })
}

/// A clamped NURBS curve cut where it has corners (interior knots repeated `degree` times, as a
/// font's outline has at each on-curve point), so each smooth piece is its own edge and face:
/// OpenCascade's booleans fail on side faces with creases inside them. Straight pieces become lines.
fn split_at_corners(degree: usize, poles: &[DVec3], weights: &[f64], knots: &[f64]) -> Vec<Path> {
    let (d, n) = (degree, poles.len());
    if d < 2 || weights.len() != n || knots.len() != n + d + 1 { return vec![] }
    // The poles the curve passes through: the last of each run of `d` equal interior knots.
    let mut cuts = vec![0];
    let mut j = d + 1;
    while j < n {
        let mut m = 1;
        while j + m < n && knots[j + m] == knots[j] { m += 1 }
        if m >= d { cuts.push(j + m - 1 - d) }
        j += m;
    }
    cuts.push(n - 1);
    if cuts.len() < 3 { return vec![] }
    cuts.windows(2).map(|w| {
        let (s, e) = (w[0], w[1]);
        let ps = &poles[s..=e];
        let straight = ps.iter().all(|p| (*p - ps[0]).cross(ps[ps.len() - 1] - ps[0]).length() <= 1e-9 * (1.0 + (ps[ps.len() - 1] - ps[0]).length_squared()));
        if straight && weights[s..=e].iter().all(|&w| (w - weights[s]).abs() < 1e-12) {
            return Path::Polyline { points: vec![ps[0], ps[ps.len() - 1]], closed: false };
        }
        let mut k = vec![knots[s + 1]];
        k.extend_from_slice(&knots[s + 1..e + d + 1]);
        k.push(knots[e + d]);
        Path::Nurbs { degree: d, poles: ps.to_vec(), weights: weights[s..=e].to_vec(), knots: k }
    }).collect()
}

/// An ellipse as the shim reads it, with the longer radius first as OpenCascade needs.
fn ellipse_numbers(c: DVec3, n: DVec3, major: DVec3, minor: f64) -> Result<Vec<f64>, KernelError> {
    let r = major.length();
    if !(r > 0.0) || !(minor > 0.0) || !r.is_finite() || !minor.is_finite() { return Err(KernelError::Invalid("an ellipse needs two radii greater than zero")) }
    let (axis, big, small) = if r >= minor { (major / r, r, minor) } else { (n.normalize().cross(major / r), minor, r) };
    let mut v = vec![5.0];
    for p in [c, n, axis] { v.extend(p.to_array()) }
    v.extend([big, small]);
    Ok(v)
}

fn path_numbers(path: &Path) -> Result<Vec<f64>, KernelError> {
    Ok(match path {
        Path::Circle { center, normal, radius } => {
            if *radius <= 0.0 { return Err(KernelError::Invalid("radius must be positive")) }
            vec![1.0, center.x, center.y, center.z, normal.x, normal.y, normal.z, *radius]
        }
        Path::Polyline { points, closed } => {
            if points.len() < 2 { return Err(KernelError::Invalid("a path needs two points")) }
            let mut v = vec![if *closed { 0.0 } else { 2.0 }, points.len() as f64];
            for p in points { v.extend(p.to_array()) }
            v
        }
        Path::Spline { points, closed } => {
            if points.len() < 2 { return Err(KernelError::Invalid("a path needs two points")) }
            let mut v = vec![3.0, points.len() as f64, if *closed { 1.0 } else { 0.0 }];
            for p in points { v.extend(p.to_array()) }
            v
        }
        Path::Cv { points, closed } => {
            if points.len() < 2 { return Err(KernelError::Invalid("a path needs two control points")) }
            let mut v = vec![8.0, points.len() as f64, if *closed { 1.0 } else { 0.0 }];
            for p in points { v.extend(p.to_array()) }
            v
        }
        Path::Nurbs { degree, poles, weights, knots } => {
            let (d, n) = (*degree, poles.len());
            if d < 1 || n < d + 1 || weights.len() != n || knots.len() != n + d + 1 { return Err(KernelError::Invalid("a NURBS curve's knots and weights do not match its poles")) }
            let mut v = vec![9.0, d as f64, n as f64, knots.len() as f64];
            for p in poles { v.extend(p.to_array()) }
            v.extend(weights);
            v.extend(knots);
            v
        }
        Path::Arc { start, mid, end } => [4.0].into_iter().chain([start, mid, end].into_iter().flat_map(|p| p.to_array())).collect(),
        Path::Ellipse { center, normal, major, minor } => ellipse_numbers(*center, *normal, *major, *minor)?,
        Path::Contour(pieces) => {
            if pieces.is_empty() { return Err(KernelError::Invalid("a contour needs a piece")) }
            let mut v = vec![6.0, pieces.len() as f64];
            for p in pieces { v.extend(path_numbers(p)?) }
            v
        }
        Path::Spiral { origin, axis, x, radius, length, turns, left } => {
            let n = axis.normalize();
            let x = (*x - n * x.dot(n)).normalize();
            if !(*radius > 0.0 && *length > 0.0 && *turns > 0.0) || !x.is_finite() { return Err(KernelError::Invalid("a spiral needs a radius, a length and turns greater than zero")) }
            let mut v = vec![7.0];
            for a in [*origin, n, x] { v.extend(a.to_array()) }
            v.extend([*radius, *length, *turns, if *left { 1.0 } else { 0.0 }]);
            v
        }
    })
}

/// Our own sentences from the shim go to the user as they are; OpenCascade's are kernel failures.
fn shim(e: String) -> KernelError {
    if e.starts_with("kernel:") { KernelError::Failed(e) } else { KernelError::Refused(e) }
}

fn history(h: ShapeHistory) -> History {
    let pairs = |v: Vec<(usize, usize)>| v.into_iter().map(|(a, b)| (a as u32, b as u32)).collect::<Vec<_>>();
    let [f0, f1] = h.faces;
    let [e0, e1] = h.edges;
    History { faces: [pairs(f0), pairs(f1)], edges: [pairs(e0), pairs(e1)], generated_faces: pairs(h.generated_faces) }
}

fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i { parent[i] = parent[parent[i]]; i = parent[i] }
    i
}

impl Kernel for Occt {
    type Solid = Shape;

    fn box_from_corners(&self, a: DVec3, b: DVec3) -> Shape {
        Shape::box_from_corners(a, b)
    }

    fn extrude(&self, profile: &Profile, frame: &Frame, e: &Extent) -> Result<Shape, KernelError> {
        if let (true, Profile::Circle { .. } | Profile::Polygon(_)) = (e.is_plain(), profile) {
            let wire = match profile {
                Profile::Circle { center, radius } => {
                    if *radius <= 0.0 { return Err(KernelError::Invalid("radius must be positive")) }
                    Wire::from_edges([&Edge::circle(frame.point(*center), frame.normal, *radius)])
                }
                Profile::Polygon(pts) => {
                    if pts.len() < 3 { return Err(KernelError::Invalid("a polygon needs three corners")) }
                    let corners: Vec<DVec3> = pts.iter().map(|p| frame.point(*p)).collect();
                    let edges: Vec<Edge> = (0..corners.len())
                        .map(|i| Edge::segment(corners[i], corners[(i + 1) % corners.len()]))
                        .collect();
                    Wire::from_edges(&edges)
                }
                _ => unreachable!(),
            };
            return Ok(Shape::from(Face::from_wire(&wire).extrude(frame.normal * e.distance)));
        }
        let n = frame.normal.normalize().to_array();
        Shape::extrude_section(&section(profile, frame)?, n, e.distance, e.back, e.angle, e.thickness, e.outer).map_err(shim)
    }

    fn sample(&self, path: &Path, n: usize) -> Result<Vec<DVec3>, KernelError> {
        Shape::sample_section(&path_numbers(path)?, n).map_err(shim)
    }

    fn extrude_face(&self, s: &Shape, face: u32, e: &Extent) -> Result<Shape, KernelError> {
        let f = s.face_at(face as usize).ok_or(KernelError::Invalid("that face no longer exists"))?;
        let normal = self.face_normal(s, face).ok_or(KernelError::Invalid("that face has no direction to extrude in"))?;
        if !normal.is_finite() || normal.length() < 0.5 { return Err(KernelError::Invalid("that face has no direction to extrude in")) }
        if e.is_plain() { return Ok(Shape::from(f.extrude(normal.normalize() * e.distance))) }
        s.extrude_face_shaped(face as usize, normal.normalize().to_array(), e.distance, e.back, e.angle, e.thickness, e.outer).map_err(shim)
    }

    fn extrude_along(&self, profile: &Profile, frame: &Frame, dir: DVec3, e: &Extent) -> Result<Shape, KernelError> {
        Shape::extrude_section(&section(profile, frame)?, dir.normalize().to_array(), e.distance, e.back, e.angle, e.thickness, e.outer).map_err(shim)
    }

    fn extrude_face_along(&self, s: &Shape, face: u32, dir: DVec3, e: &Extent) -> Result<Shape, KernelError> {
        s.face_at(face as usize).ok_or(KernelError::Invalid("that face no longer exists"))?;
        s.extrude_face_shaped(face as usize, dir.normalize().to_array(), e.distance, e.back, e.angle, e.thickness, e.outer).map_err(shim)
    }

    fn face_normal(&self, s: &Shape, face: u32) -> Option<DVec3> {
        let f = s.face_at(face as usize)?;
        // The outward normal at the middle of the face's parameters. (Projecting its centre of
        // mass, as normal_at_center does, aborts where that centre lies on an axis, as a whole
        // cylinder's does; it is kept for a face the parameter map can't read.)
        if let Ok((_, pts)) = self.face_uvn(s, face, true, &[DVec3::new(0.5, 0.5, 0.0), DVec3::new(0.5, 0.5, 1.0)]) {
            let n = pts[1] - pts[0];
            if n.is_finite() && n.length() > 0.5 { return Some(n.normalize()) }
        }
        let n = f.normal_at_center();
        (n.is_finite() && n.length() > 0.5).then(|| n.normalize())
    }

    fn boolean(&self, a: &Shape, b: &Shape, op: BooleanOp) -> Result<Traced<Shape>, KernelError> {
        let kind = match op {
            BooleanOp::Union => BooleanKind::Union,
            BooleanOp::Difference => BooleanKind::Difference,
            BooleanOp::Intersection => BooleanKind::Intersection,
        };
        let (solid, h) = a.boolean_with_history(b, kind).map_err(KernelError::Failed)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn is_sheet(&self, s: &Shape) -> bool { s.is_sheet() }

    fn solid_count(&self, s: &Shape) -> usize {
        // opencascade-rs has no solid iterator, and a boolean returns a Compound even when it holds
        // one solid. Faces of one closed solid are connected through shared edges, so count the
        // connected groups of faces.
        if s.shape_type() == ShapeType::Solid { return 1 }
        let faces: Vec<_> = s.faces().collect();
        let mut parent: Vec<usize> = (0..faces.len()).collect();
        let mut owner: HashMap<String, usize> = HashMap::new();
        for (i, face) in faces.iter().enumerate() {
            for edge in face.edges() {
                let j = *owner.entry(edge_points(&edge).1).or_insert(i);
                let (a, b) = (root(&mut parent, i), root(&mut parent, j));
                parent[a] = b;
            }
        }
        (0..faces.len()).filter(|&i| root(&mut parent, i) == i).count()
    }

    fn face_count(&self, s: &Shape) -> usize { s.faces().count() }

    fn edge_count(&self, s: &Shape) -> usize { s.edge_count() }

    fn blend(&self, s: &Shape, edges: &[u32], size: f64, kind: Blend, angle: f64, variable: &[crate::blend::VariablePoint]) -> Result<Traced<Shape>, KernelError> {
        let edges: Vec<usize> = edges.iter().map(|&e| e as usize).collect();
        let points: Vec<f64> = variable.iter().flat_map(|v| [v.edge as f64, v.point.x, v.point.y, v.point.z, v.scale]).collect();
        let (solid, h) = s.blend_edges_with_history(&edges, size, kind == Blend::Chamfer, angle, &points).map_err(|e| KernelError::Blend {
            edges: e.edges.iter().map(|&i| i as u32).collect(),
            reason: e.reason,
        })?;
        Ok(Traced { solid, history: history(h) })
    }

    fn blend_with_yblend(&self, s: &Shape, edges: &[u32], size: f64, kind: Blend, angle: f64, variable: &[crate::blend::VariablePoint]) -> Result<Traced<Shape>, KernelError> {
        let edges: Vec<usize> = edges.iter().map(|&e| e as usize).collect();
        let points: Vec<f64> = variable.iter().flat_map(|v| [v.edge as f64, v.point.x, v.point.y, v.point.z, v.scale]).collect();
        let (solid, h) = s.blend_edges_with_yblend(&edges, size, kind == Blend::Chamfer, angle, &points).map_err(|e| KernelError::Blend {
            edges: e.edges.iter().map(|&i| i as u32).collect(),
            reason: e.reason,
        })?;
        Ok(Traced { solid, history: history(h) })
    }

    fn fillet_shell(&self, s: &Shape, open_faces: &[u32], outer_edges: &[u32], inner_edges: &[u32], thickness: f64, radius: f64, outer_variable: &[crate::blend::VariablePoint], inner_variable: &[crate::blend::VariablePoint], shape: crate::blend::FilletShape) -> Result<Traced<Shape>, KernelError> {
        // First, shell the body to create a hollow solid
        let open_faces_usize: Vec<usize> = open_faces.iter().map(|&f| f as usize).collect();
        let (shelled, h1) = s.shell_with_history(&open_faces_usize, thickness).map_err(shim)?;

        let mut traced = Traced { solid: shelled, history: history(h1) };

        // Fillet outer edges if any (using Y-blend for corner patch fallback)
        if !outer_edges.is_empty() {
            let edges: Vec<usize> = outer_edges.iter().map(|&e| e as usize).collect();
            let points: Vec<f64> = outer_variable.iter().flat_map(|v| [v.edge as f64, v.point.x, v.point.y, v.point.z, v.scale]).collect();
            let (solid, h) = traced.solid.blend_edges_with_yblend(&edges, radius, false, 0.0, &points).map_err(|e| KernelError::Blend {
                edges: e.edges.iter().map(|&i| i as u32).collect(),
                reason: e.reason,
            })?;
            traced = Traced { solid, history: history(h) };
        }

        // Fillet inner edges if any (using Y-blend for corner patch fallback)
        if !inner_edges.is_empty() {
            let edges: Vec<usize> = inner_edges.iter().map(|&e| e as usize).collect();
            let points: Vec<f64> = inner_variable.iter().flat_map(|v| [v.edge as f64, v.point.x, v.point.y, v.point.z, v.scale]).collect();
            let (solid, h) = traced.solid.blend_edges_with_yblend(&edges, radius, false, 0.0, &points).map_err(|e| KernelError::Blend {
                edges: e.edges.iter().map(|&i| i as u32).collect(),
                reason: e.reason,
            })?;
            traced = Traced { solid, history: history(h) };
        }

        // Apply Conic/G2 shape if needed
        if matches!(shape, crate::blend::FilletShape::Conic | crate::blend::FilletShape::G2) {
            // For fillet shell, we need to reshape both outer and inner fillets
            // This is a simplified version - in practice we'd need to track which faces were generated
            // For now, we'll skip the reshape_fillets for fillet shell as it requires tracking generated faces
        }

        Ok(traced)
    }

    fn transform(&self, s: &Shape, m: &Motion) -> Shape {
        // opencascade-rs shapes are not Clone; every step below copies.
        let at_origin = s.translated(-m.pivot);
        let scaled = if m.scale == 1.0 { at_origin } else { at_origin.scaled(DVec3::ZERO, m.scale) };
        let turned = if m.angle == 0.0 { scaled } else { scaled.rotated(m.axis.normalize(), m.angle) };
        turned.translated(m.pivot + m.offset)
    }

    fn revolve(&self, profile: &Profile, frame: &Frame, axis_point: DVec3, axis_dir: DVec3, angle: f64, thickness: f64) -> Result<Shape, KernelError> {
        let axis = [axis_point.x, axis_point.y, axis_point.z, axis_dir.x, axis_dir.y, axis_dir.z];
        Shape::revolve_section(&section(profile, frame)?, axis, angle, thickness).map_err(shim)
    }

    fn loft(&self, sections: &[(Profile, Frame)]) -> Result<Shape, KernelError> {
        let mut all = Vec::new();
        for (p, f) in sections { all.extend(section(p, f)?) }
        Shape::loft_sections(&all).map_err(shim)
    }

    fn loft_sheet(&self, curves: &[Path], looped: bool, simplify: bool) -> Result<Shape, KernelError> {
        let mut all = Vec::new();
        for c in curves { all.extend(path_numbers(c)?) }
        Shape::loft_sheet(&all, looped, simplify).map_err(shim)
    }

    fn revolve_curve(&self, curve: &Path, axis_point: DVec3, axis_dir: DVec3, angle: f64) -> Result<Shape, KernelError> {
        let axis = [axis_point.x, axis_point.y, axis_point.z, axis_dir.x, axis_dir.y, axis_dir.z];
        Shape::revolve_sheet(&path_numbers(curve)?, axis, angle).map_err(shim)
    }

    fn extrude_curve(&self, curve: &Path, shift: DVec3, vector: DVec3) -> Result<Shape, KernelError> {
        Shape::extrude_sheet(&path_numbers(curve)?, shift.to_array(), vector.to_array()).map_err(shim)
    }

    fn sweep_curve(&self, curve: &Path, path: &Path) -> Result<Shape, KernelError> {
        Shape::sweep_sheet(&path_numbers(curve)?, &path_numbers(path)?).map_err(shim)
    }

    fn sweep(&self, profile: &Profile, frame: &Frame, path: &Path, twist: f64, scale: f64) -> Result<Shape, KernelError> {
        Shape::sweep_section(&section(profile, frame)?, &path_numbers(path)?, twist, scale).map_err(shim)
    }

    fn sweep_guided(&self, profile: &Profile, frame: &Frame, path: &Path, guides: &[Path], method: u8, parallel: bool, round: bool) -> Result<Shape, KernelError> {
        let mut guide = Vec::new();
        for g in guides { guide.extend(path_numbers(g)?) }
        Shape::sweep_guided(&section(profile, frame)?, &path_numbers(path)?, &guide, method as i32, parallel, round).map_err(shim)
    }

    fn curve_regions(&self, curves: &[Path], origin: DVec3, normal: DVec3) -> Result<Vec<Shape>, KernelError> {
        let mut all = Vec::new();
        for c in curves { all.extend(path_numbers(c)?) }
        let plane = [origin.x, origin.y, origin.z, normal.x, normal.y, normal.z];
        let regions = Shape::curve_regions(&all, &plane).map_err(shim)?;
        Ok(regions.faces().map(|f| Shape::from(f)).collect())
    }

    fn simplify_flat(&self, shape: &Shape) -> Result<Shape, KernelError> {
        shape.simplified_flat().map_err(shim)
    }

    fn loft_faces(&self, faces: &[&Shape]) -> Result<Shape, KernelError> {
        Shape::loft_faces(faces).map_err(shim)
    }

    fn loft_sheet_guided(&self, curves: &[Path], guides: &[Path], simplify: bool, trim: [bool; 2]) -> Result<Shape, KernelError> {
        let mut all = Vec::new();
        for c in curves { all.extend(path_numbers(c)?) }
        let mut rails = Vec::new();
        for g in guides { rails.extend(path_numbers(g)?) }
        Shape::loft_sheet_guided(&all, &rails, simplify, trim).map_err(shim)
    }

    fn loft_guided(&self, sections: &[(Profile, Frame)], guides: &[Path]) -> Result<Shape, KernelError> {
        let mut all = Vec::new();
        for (p, f) in sections { all.extend(section(p, f)?) }
        let mut rails = Vec::new();
        for g in guides { rails.extend(path_numbers(g)?) }
        Shape::loft_guided(&all, &rails).map_err(shim)
    }

    fn offset_faces(&self, s: &Shape, faces: &[u32], distance: f64, angle: f64) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.offset_faces_with_history(&faces, distance, angle).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn move_faces(&self, s: &Shape, faces: &[u32], m: &Motion) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let a = m.axis.normalize_or_zero();
        let motion = [m.offset.x, m.offset.y, m.offset.z, m.pivot.x, m.pivot.y, m.pivot.z, a.x, a.y, a.z, m.angle];
        let (solid, h) = s.move_faces_with_history(&faces, motion).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn move_edges(&self, s: &Shape, edges: &[u32], m: &Motion) -> Result<Traced<Shape>, KernelError> {
        let edges: Vec<usize> = edges.iter().map(|&e| e as usize).collect();
        let a = m.axis.normalize_or_zero();
        let motion = [m.offset.x, m.offset.y, m.offset.z, m.pivot.x, m.pivot.y, m.pivot.z, a.x, a.y, a.z, m.angle];
        let (solid, h) = s.move_edges_with_history(&edges, motion).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn shell(&self, s: &Shape, faces: &[u32], thickness: f64) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.shell_with_history(&faces, thickness).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn cut(&self, s: &Shape, cutters: &[(Path, DVec3)], extra: &[&Shape], length: f64) -> Result<(Traced<Shape>, Vec<Shape>), KernelError> {
        let (solid, h, rest) = s.cut_with_history(&cutter_numbers(cutters)?, length, extra).map_err(shim)?;
        Ok((Traced { solid, history: history(h) }, rest))
    }

    fn imprint(&self, s: &Shape, faces: &[u32], cutters: &[(Path, DVec3)], extra: &[&Shape], length: f64) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.imprint_with_history(&faces, &cutter_numbers(cutters)?, length, extra).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn imprint_projected(&self, s: &Shape, faces: &[u32], cutters: &[(Path, DVec3)], length: f64, both: bool, hide: bool, extend: i32) -> Result<Traced<Shape>, KernelError> {
        if cutters.is_empty() { return Err(KernelError::Invalid("select the curves to imprint")) }
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.imprint_projected_with_history(&faces, &cutter_numbers(cutters)?, length, both, hide, extend).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn project(&self, s: &Shape, faces: &[u32], curves: &[(Path, DVec3)], length: f64, both: bool, hide: bool) -> Result<Vec<Path>, KernelError> {
        if curves.is_empty() { return Err(KernelError::Invalid("select the curves to project")) }
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        nurbs_paths(&s.project_curves(&faces, &cutter_numbers(curves)?, length, both, hide).map_err(shim)?)
    }

    fn deform(&self, bodies: &[&Shape], reference: &Shape, rface: u32, target: &Shape, tface: u32, o: &DeformOptions) -> Result<Vec<Shape>, KernelError> {
        let flag = |b: bool| if b { 1.0 } else { 0.0 };
        let mut opts = vec![o.scale[0], o.scale[1], o.scale[2], o.offset[0], o.offset[1], o.offset[2], flag(o.mirror), flag(o.swap), flag(o.normal), flag(o.reblend)];
        opts.extend_from_slice(&o.along);
        Shape::deform(bodies, reference, rface as usize, target, tface as usize, &opts).map_err(shim)
    }

    fn edge_faces(&self, s: &Shape, edge: u32, points: &[DVec3]) -> Result<Vec<f64>, KernelError> {
        let data: Vec<f64> = points.iter().flat_map(|p| p.to_array()).collect();
        s.edge_faces(edge as usize, &data).map_err(shim)
    }

    fn face_uvn(&self, s: &Shape, face: u32, map: bool, points: &[DVec3]) -> Result<([f64; 2], Vec<DVec3>), KernelError> {
        let data: Vec<f64> = points.iter().flat_map(|p| p.to_array()).collect();
        let raw = s.face_uvn(face as usize, map, &data).map_err(shim)?;
        if raw.len() != 2 + data.len() {
            return Err(KernelError::Invalid("the face gave the wrong number of points"));
        }
        Ok(([raw[0], raw[1]], raw[2..].chunks(3).map(|c| DVec3::new(c[0], c[1], c[2])).collect()))
    }

    fn with_material(&self, s: &Shape, m: Material) -> Result<(Shape, bool), KernelError> {
        let kind = match m { Material::Default => 0, Material::Empty => 1, Material::Inside => 2, Material::Outside => 3 };
        s.material(kind).map_err(shim)
    }

    fn regions(&self, bodies: &[&Shape]) -> Result<Vec<Shape>, KernelError> {
        Shape::regions(bodies).map_err(shim)
    }

    fn isoparam_split(&self, s: &Shape, face: u32, along_u: bool, point: DVec3, params: &[f64], subdivide: bool) -> Result<Traced<Shape>, KernelError> {
        let (solid, h) = s.isoparam_split_with_history(face as usize, along_u, point.to_array(), params, subdivide).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn isoparam(&self, s: &Shape, face: u32, point: DVec3, along_u: bool) -> Result<Vec<Path>, KernelError> {
        nurbs_paths(&s.isoparam(face as usize, point.to_array(), along_u).map_err(shim)?)
    }

    fn meet(&self, a: &Shape, b: &Shape) -> Result<Vec<Path>, KernelError> {
        nurbs_paths(&a.meet_curves(b).map_err(shim)?)
    }

    fn project_curve_curve(&self, a: &(Path, DVec3), b: &(Path, DVec3), length: f64) -> Result<Vec<Path>, KernelError> {
        nurbs_paths(&Shape::project_curve_curve(&cutter_numbers(&[a.clone(), b.clone()])?, length).map_err(shim)?)
    }

    #[allow(clippy::too_many_arguments)]
    fn draft_faces(&self, s: &Shape, faces: &[u32], pull: DVec3, origin: DVec3, neutral: DVec3, angle: f64, each: &[[f64; 4]]) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.draft_faces_with_history(&faces, pull, origin, neutral, angle, each).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn hidden_lines(&self, solids: &[&Shape], origin: DVec3, toward: DVec3, x: DVec3, deflection: f64) -> Result<Vec<DrawnLine>, KernelError> {
        let flat = Shape::hidden_lines(solids, origin, toward, x, deflection).map_err(shim)?;
        let mut lines = Vec::new();
        let mut i = 0;
        while i + 2 <= flat.len() {
            let (hidden, n) = (flat[i] != 0.0, flat[i + 1] as usize);
            let end = i + 2 + 2 * n;
            if end > flat.len() { return Err(KernelError::Invalid("the drawing came back cut short")) }
            lines.push(DrawnLine { hidden, points: flat[i + 2..end].chunks(2).map(|p| [p[0], p[1]]).collect() });
            i = end;
        }
        Ok(lines)
    }

    fn project_outline(&self, s: &Shape, origin: DVec3, normal: DVec3, x: DVec3) -> Result<Vec<Path>, KernelError> {
        nurbs_paths(&s.project_outline(origin, normal, x).map_err(shim)?)
    }

    fn bridge_surface(&self, a: (&Shape, u32), b: (&Shape, u32), same: bool, tension: f64) -> Result<Shape, KernelError> {
        Shape::bridge_surface(a.0, a.1 as usize, b.0, b.1 as usize, same, tension).map_err(shim)
    }

    fn sheet_fillet(&self, a: &Shape, b: &Shape, width: f64, chamfer: bool, sense: [bool; 2], trim: u8) -> Result<[Option<Shape>; 3], KernelError> {
        Shape::sheet_fillet(a, b, width, chamfer, sense, trim as i32).map_err(shim)
    }

    fn patch_within(&self, curves: &[Path], edges: &[(&Shape, Vec<(u32, u32)>)], tolerance: f64) -> Result<Shape, KernelError> {
        self.patch_guided(curves, edges, tolerance, &[])
    }

    fn patch_guided(&self, curves: &[Path], edges: &[(&Shape, Vec<(u32, u32)>)], tolerance: f64, guides: &[Path]) -> Result<Shape, KernelError> {
        let curves: Vec<(Path, DVec3)> = curves.iter().map(|c| (c.clone(), DVec3::Z)).collect();
        let guides: Vec<(Path, DVec3)> = guides.iter().map(|c| (c.clone(), DVec3::Z)).collect();
        let edges: Vec<(&Shape, Vec<(usize, u32)>)> = edges.iter().map(|(s, e)| (*s, e.iter().map(|&(i, t)| (i as usize, t)).collect())).collect();
        let tol = if tolerance > 0.0 { tolerance } else { PATCH_TOLERANCE };
        Shape::patch(&cutter_numbers(&curves)?, &edges, &cutter_numbers(&guides)?, tol).map_err(shim)
    }

    fn patch_with_quality(&self, curves: &[Path], edges: &[(&Shape, Vec<(u32, u32)>)], tolerance: f64, guides: &[Path]) -> Result<(Shape, f64, f64, f64), KernelError> {
        let curves: Vec<(Path, DVec3)> = curves.iter().map(|c| (c.clone(), DVec3::Z)).collect();
        let guides: Vec<(Path, DVec3)> = guides.iter().map(|c| (c.clone(), DVec3::Z)).collect();
        let edges: Vec<(&Shape, Vec<(usize, u32)>)> = edges.iter().map(|(s, e)| (*s, e.iter().map(|&(i, t)| (i as usize, t)).collect())).collect();
        let tol = if tolerance > 0.0 { tolerance } else { PATCH_TOLERANCE };
        Shape::patch_with_quality(&cutter_numbers(&curves)?, &edges, &cutter_numbers(&guides)?, tol).map_err(shim)
    }

    fn patch_trim(&self, target: &Shape, base: &Shape, edges: &[u32], hole: bool) -> Result<Shape, KernelError> {
        base.patch_trim(target, &edges.iter().map(|&e| e as usize).collect::<Vec<_>>(), hole).map_err(shim)
    }

    fn thicken(&self, s: &Shape, front: f64, back: f64) -> Result<Shape, KernelError> {
        s.thicken(front, back).map_err(shim)
    }

    fn thicken_faces(&self, s: &Shape, faces: &[u32], front: f64, back: f64) -> Result<Shape, KernelError> {
        s.thicken_faces(&faces.iter().map(|&f| f as usize).collect::<Vec<_>>(), front, back).map_err(shim)
    }

    fn subdivide_faces(&self, s: &Shape, faces: &[u32]) -> Result<Shape, KernelError> {
        s.subdivide_faces(&faces.iter().map(|&f| f as usize).collect::<Vec<_>>()).map_err(shim)
    }

    fn move_face_poles(&self, s: &Shape, moves: &[(u32, u32, DVec3)]) -> Result<Shape, KernelError> {
        let m: Vec<(usize, usize, [f64; 3])> = moves.iter().map(|&(f, p, d)| (f as usize, p as usize, d.to_array())).collect();
        s.move_face_poles(&m).map_err(shim)
    }

    fn rebuild_faces(&self, s: &Shape, faces: &[u32], how: &FaceRebuild) -> Result<(Shape, Vec<RebuiltFace>), KernelError> {
        let idx: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let p = [
            if how.explicit { 1.0 } else { 0.0 },
            how.degree[0] as f64, how.degree[1] as f64, how.spans[0] as f64, how.spans[1] as f64,
            how.tolerance, how.extend[0], how.extend[1], if how.shrink { 1.0 } else { 0.0 },
        ];
        let made = s.rebuild_faces(&idx, &p).map_err(shim)?;
        let info = rebuilt(s, &made, faces)?;
        Ok((made, info))
    }

    fn edge_curvature(&self, s: &Shape, edge: u32, n: usize) -> Result<Vec<CombTooth>, KernelError> {
        Ok(s.edge_curvature(edge as usize, n).map_err(shim)?.into_iter().map(|(at, dir, k)| CombTooth { at, dir, k }).collect())
    }

    fn offset_edge_tools(&self, s: &Shape, edges: &[u32], d: f64, side: u32) -> Result<(Vec<u32>, Shape), KernelError> {
        let edges: Vec<usize> = edges.iter().map(|&e| e as usize).collect();
        let faces = s.offset_edge_faces(&edges, side as i32).map_err(shim)?;
        let tube = s.edge_tube(&edges, d).map_err(shim)?;
        Ok((faces.into_iter().map(|f| f as u32).collect(), tube))
    }

    fn round_piece(&self, body: &Shape, rounded: &Shape, a: (DVec3, DVec3), b: (DVec3, DVec3)) -> Result<Shape, KernelError> {
        let planes = [a.0.x, a.0.y, a.0.z, a.1.x, a.1.y, a.1.z, b.0.x, b.0.y, b.0.z, b.1.x, b.1.y, b.1.z];
        body.round_piece(rounded, &planes).map_err(shim)
    }

    fn reshape_fillets(&self, s: &Shape, faces: &[u32], g2: bool, tension: f64) -> Result<Shape, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        s.reshape_fillets(&faces, if g2 { 3 } else { 2 }, tension).map_err(shim)
    }

    fn flatten_fillets(&self, s: &Shape, faces: &[u32]) -> Result<Shape, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        s.reshape_fillets(&faces, 1, 0.5).map_err(shim)
    }

    fn unwrap_face(&self, s: &Shape, face: u32) -> Result<Shape, KernelError> {
        s.unwrap_face(face as usize).map_err(shim)
    }

    fn untrim_face(&self, s: &Shape, face: u32, keep_edges: bool) -> Result<Shape, KernelError> {
        s.untrim_face(face as usize, keep_edges).map_err(shim)
    }

    fn match_faces(&self, s: &Shape, faces: &[u32], target: &Shape, tface: u32, caps: &[f64], solver: &str, skew: f64) -> Result<Shape, KernelError> {
        let idx: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        s.match_faces(&idx, target, tface as usize, caps, solver, skew).map_err(shim)
    }

    fn raise_faces(&self, s: &Shape, faces: &[u32]) -> Result<(Shape, Vec<RebuiltFace>), KernelError> {
        let idx: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let made = s.raise_faces(&idx).map_err(shim)?;
        let info = rebuilt(s, &made, faces)?;
        Ok((made, info))
    }

    fn nominal_faces(&self, s: &Shape, faces: &[u32]) -> Result<(Shape, Vec<RebuiltFace>), KernelError> {
        let idx: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let made = s.raise_faces_by(&idx, 0).map_err(shim)?;
        let info = rebuilt(s, &made, faces)?;
        Ok((made, info))
    }

    fn extension_only(&self, s: &Shape, grown: &Shape) -> Result<Shape, KernelError> {
        s.extension_only(grown).map_err(shim)
    }

    fn extend_sheet_to(&self, s: &Shape, edge: u32, target: &Shape, shape: SheetExtension, how: SheetLimit) -> Result<Shape, KernelError> {
        s.extend_sheet_to(edge as usize, target, shape as i32, how as i32).map_err(shim)
    }

    fn extend_sheet(&self, s: &Shape, edge: u32, distance: f64, shape: SheetExtension) -> Result<Shape, KernelError> {
        if !s.is_sheet() { return Err(KernelError::Invalid("extend edges of sheets; that body is solid")) }
        s.extend_sheet(edge as usize, distance, shape as i32).map_err(shim)
    }

    fn join_sheets(&self, sheets: &[&Shape]) -> Result<Shape, KernelError> {
        Shape::join_sheets(sheets, JOIN_TOLERANCE).map_err(shim)
    }

    fn unjoin(&self, s: &Shape, faces: bool) -> Result<Vec<Shape>, KernelError> {
        s.unjoin(faces).map_err(shim)
    }

    fn face_sheet(&self, s: &Shape, face: u32, size: f64) -> Result<Shape, KernelError> {
        s.face_sheet(face as usize, size).map_err(shim)
    }

    fn revolve_face(&self, s: &Shape, face: u32, axis_point: DVec3, axis_dir: DVec3, angle: f64) -> Result<Shape, KernelError> {
        s.form_face(face as usize, 0, &[axis_point.x, axis_point.y, axis_point.z, axis_dir.x, axis_dir.y, axis_dir.z, angle]).map_err(shim)
    }

    fn sweep_face(&self, s: &Shape, face: u32, path: &Path) -> Result<Shape, KernelError> {
        s.form_face(face as usize, 1, &path_numbers(path)?).map_err(shim)
    }

    fn spline_sheet(&self, data: &[f64]) -> Result<Shape, KernelError> {
        Shape::spline_sheet(data).map_err(shim)
    }
    fn polyhedron(&self, data: &[f64]) -> Result<Shape, KernelError> {
        Shape::polyhedron(data).map_err(shim)
    }
    fn plane_sheet(&self, origin: DVec3, normal: DVec3, size: f64) -> Result<Shape, KernelError> {
        Shape::plane_sheet(origin, normal, size).map_err(shim)
    }

    fn unify(&self, s: &Shape) -> Result<Traced<Shape>, KernelError> {
        let (solid, h) = s.unify_with_history().map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn dissolve_edges(&self, s: &Shape, edges: &[u32]) -> Result<Traced<Shape>, KernelError> {
        let ids: Vec<usize> = edges.iter().map(|&e| e as usize).collect();
        let (solid, h) = s.dissolve_edges_with_history(&ids).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn reversed(&self, s: &Shape) -> Result<Shape, KernelError> { Ok(s.reversed()) }

    fn stretch(&self, s: &Shape, pivot: DVec3, m: glam::DMat3) -> Result<Shape, KernelError> {
        // Row by row, then the pivot.
        let t = m.transpose().to_cols_array();
        let mut a = [0.0; 12];
        a[..9].copy_from_slice(&t);
        a[9..].copy_from_slice(&pivot.to_array());
        s.stretched(&a).map_err(shim)
    }

    fn boundary_edges(&self, s: &Shape) -> Vec<u32> {
        s.boundary_edges().into_iter().map(|i| i as u32).collect()
    }

    fn edge_angles(&self, s: &Shape) -> Vec<f64> {
        s.edge_angles()
    }

    fn clear_mesh(&self, s: &Shape) { s.clear_mesh() }

    fn face_poles(&self, s: &Shape) -> Vec<Vec<Vec<DVec3>>> {
        let raw = s.face_poles();
        let (mut out, mut i) = (Vec::new(), 0);
        while i + 1 < raw.len() {
            let (nu, nv) = (raw[i] as usize, raw[i + 1] as usize);
            i += 2;
            let mut rows = Vec::with_capacity(nu);
            for _ in 0..nu {
                rows.push((0..nv).map(|_| { let p = DVec3::new(raw[i], raw[i + 1], raw[i + 2]); i += 3; p }).collect());
            }
            out.push(rows);
        }
        out
    }

    fn face_surfaces(&self, s: &Shape) -> Vec<FaceSurface> {
        s.face_surfaces().chunks_exact(9).map(|f| {
            let (at, dir) = (DVec3::new(f[2], f[3], f[4]), DVec3::new(f[5], f[6], f[7]));
            match f[0] as i32 {
                1 => FaceSurface::Plane { origin: at, normal: dir },
                2 => FaceSurface::Cylinder { origin: at, axis: dir, radius: f[1], outward: f[8] > 0.0 },
                3 => FaceSurface::Sphere { centre: at, radius: f[1], outward: f[8] > 0.0 },
                4 => FaceSurface::Round { radius: f[1] },
                _ => FaceSurface::Other,
            }
        }).collect()
    }

    fn fillet_faces(&self, s: &Shape, seeds: &[u32]) -> Vec<u32> {
        let seeds: Vec<usize> = seeds.iter().map(|&i| i as usize).collect();
        s.fillet_faces(&seeds).into_iter().map(|i| i as u32).collect()
    }

    fn remove_faces(&self, s: &Shape, faces: &[u32]) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.remove_faces_with_history(&faces).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn refillet(&self, s: &Shape, faces: &[u32], radius: f64) -> Result<Traced<Shape>, KernelError> {
        let faces: Vec<usize> = faces.iter().map(|&f| f as usize).collect();
        let (solid, h) = s.refillet_with_history(&faces, radius).map_err(shim)?;
        Ok(Traced { solid, history: history(h) })
    }

    fn mirror(&self, s: &Shape, origin: DVec3, normal: DVec3) -> Result<Shape, KernelError> {
        s.mirrored_in_plane(origin, normal).map_err(shim)
    }

    fn sphere(&self, center: DVec3, radius: f64) -> Result<Shape, KernelError> {
        Ok(Shape::sphere(radius).at(center).build())
    }

    fn is_valid(&self, s: &Shape) -> bool { s.is_valid() }

    fn tessellate(&self, s: &Shape, tolerance: f64) -> Result<Tessellation, KernelError> {
        // Mesh the whole solid once so neighbouring faces share edge points, then read it back
        // face by face to learn which triangles belong to which face.
        s.mesh_with_tolerance(tolerance).map_err(failed)?;
        let mut t = Tessellation::default();
        for (face_id, face) in s.faces().enumerate() {
            let mesh = Shape::from(&face).mesh_with_tolerance(tolerance).map_err(failed)?;
            let offset = t.positions.len() as u32;
            t.positions.extend(mesh.vertices.iter().map(|v| v.to_array()));
            t.normals.extend(surface_normals(&face, &mesh));
            t.indices.extend(mesh.indices.iter().map(|&i| offset + i as u32));
            t.face_ids.extend(std::iter::repeat(face_id as u32).take(mesh.indices.len() / 3));
            t.face_planes.push(plane_of(&mesh));
        }

        // Each edge once, in the kernel's numbering, so an index here is an edge a tool can name.
        t.edges = s.numbered_edges().iter().map(|e| edge_points(e).0).collect();
        Ok(t)
    }

    fn refacet(&self, s: &Shape, p: [f64; 6]) -> Result<Tessellation, KernelError> {
        let data = s.refacet(&p).map_err(KernelError::Refused)?;
        let mut t = Tessellation::default();
        let mut i = 0;
        let mut face = 0u32;
        while i + 1 < data.len() {
            let (nv, nt) = (data[i] as usize, data[i + 1] as usize);
            i += 2;
            let offset = t.positions.len() as u32;
            t.positions.extend(data[i..i + 3 * nv].chunks(3).map(|c| [c[0], c[1], c[2]]));
            i += 3 * nv;
            t.indices.extend(data[i..i + 3 * nt].iter().map(|&k| offset + k as u32));
            i += 3 * nt;
            t.face_ids.extend(std::iter::repeat(face).take(nt));
            face += 1;
        }
        Ok(t)
    }

    fn has_inflection(&self, s: &Shape) -> bool { s.has_inflection() }

    fn write_step(&self, s: &Shape, path: &FilePath) -> Result<(), KernelError> {
        s.write_step(path).map_err(failed)
    }

    fn write_iges(&self, s: &Shape, path: &FilePath) -> Result<(), KernelError> {
        s.write_iges(path).map_err(failed)
    }

    fn read_iges(&self, path: &FilePath) -> Result<Shape, KernelError> {
        let shape = Shape::read_iges(path).map_err(|_| KernelError::File("the IGES file could not be read".into()))?;
        // IGES often arrives as loose faces with gaps; repair as STEP is repaired.
        let shape = shape.healed().map_err(|e| KernelError::File(format!("the IGES geometry could not be repaired: {e}")))?;
        if shape.faces().next().is_none() {
            return Err(KernelError::File("the IGES file has no surfaces".into()));
        }
        Ok(shape)
    }

    fn read_step(&self, path: &FilePath) -> Result<Shape, KernelError> {
        let shape = Shape::read_step(path).map_err(|_| KernelError::File("the STEP file could not be read".into()))?;
        // Exported files often carry small gaps and loose tolerances; repair them on the way in,
        // as Plasticity 26 does with its repair library (see the teardown), so later fillets and
        // booleans get clean input.
        let shape = shape.healed().map_err(|e| KernelError::File(format!("the STEP geometry could not be repaired: {e}")))?;
        if shape.faces().next().is_none() {
            return Err(KernelError::File("the STEP file holds no surfaces or solids".into()));
        }
        Ok(shape)
    }

    #[cfg(feature = "rhino")]
    fn write_3dm(&self, s: &Shape, path: &FilePath) -> Result<(), KernelError> {
        // The shape as STEP text, read into the exchange model, written as .3dm.
        let temp_step = std::env::temp_dir().join(format!("w3d_export_{}.step", uuid::Uuid::new_v4()));
        s.write_step(&temp_step).map_err(|e| KernelError::File(format!("the shape could not be written as STEP: {e}")))?;
        let step_bytes = std::fs::read(&temp_step).map_err(|e| KernelError::File(format!("the temporary STEP file could not be read: {e}")));
        let _ = std::fs::remove_file(&temp_step);
        let bytes = exchange::convert(&cadmpeg_codec_step::StepCodec::default(), &step_bytes?, &cadmpeg_codec_rhino::RhinoCodec, ".3dm", true)?;
        std::fs::write(path, bytes).map_err(|e| KernelError::File(format!("the .3dm file could not be written: {e}")))
    }

    #[cfg(feature = "rhino")]
    fn read_3dm(&self, path: &FilePath) -> Result<Shape, KernelError> {
        let bytes = std::fs::read(path).map_err(|e| KernelError::File(format!("the .3dm file could not be read: {e}")))?;
        exchange::shape_through_step(&cadmpeg_codec_rhino::RhinoCodec, &bytes, ".3dm")
    }

    /// An ACIS .sat or .sab file (text or binary B-rep) read through the open cadmpeg SAT reader.
    #[cfg(feature = "rhino")]
    fn read_sat(&self, path: &FilePath) -> Result<Shape, KernelError> {
        let bytes = std::fs::read(path).map_err(|e| KernelError::File(format!("the SAT file could not be read: {e}")))?;
        exchange::shape_through_step(&cadmpeg_codec_sat::SatCodec, &bytes, "SAT")
    }

    fn native_format(&self) -> &'static str { "occt-brep" }

    fn to_native(&self, s: &Shape) -> Result<String, KernelError> { s.to_brep_text().map_err(failed) }

    fn from_native(&self, text: &str) -> Result<Shape, KernelError> { Shape::from_brep_text(text).map_err(failed) }

    #[cfg(feature = "opensubdiv")]
    fn subdivide_cage(&self, cage: &SubdCage, options: &SubdivOptions) -> Result<SubdivResult<Shape>, KernelError> {
        use opensubdiv::far::{TopologyDescriptor, TopologyRefinerFactory, PrimvarRefiner, UniformOptions, PatchTableFactory, PatchTableOptions};
        use opensubdiv::sdc::{SchemeType, Options as SdcOptions};
        use opensubdiv::vtr::TopologyError;

        // Build the OpenSubdiv topology from the cage
        let n_verts = cage.vertices.len();
        let n_faces = cage.faces.len();

        // Prepare face vertex counts and flattened vertex indices
        let num_verts_per_face: Vec<usize> = cage.faces.iter().map(|f| f.len()).collect();
        let vert_indices_per_face: Vec<u32> = cage.faces.iter().flat_map(|f| f.iter().map(|&v| v as u32)).collect();

        // Create the topology descriptor
        let mut descriptor = TopologyDescriptor::new(n_verts, &num_verts_per_face, &vert_indices_per_face);

        // Add creases if provided
        if let Some(creases) = &cage.creases {
            if creases.len() == n_verts {
                let crease_pairs: Vec<[u32; 2]> = Vec::new(); // Vertex creases handled differently in this API
                let crease_weights: Vec<f32> = creases.iter().map(|&w| w).collect();
                // Note: vertex creases are set via corner_vertex_indices in this API
                descriptor = descriptor.with_corners(&(0..n_verts).map(|i| i as u32).collect::<Vec<_>>(), &crease_weights);
            }
        }

        if let Some(edge_creases) = &cage.edge_creases {
            let crease_pairs: Vec<[u32; 2]> = edge_creases.iter().map(|((v1, v2), _)| [*v1 as u32, *v2 as u32]).collect();
            let crease_weights: Vec<f32> = edge_creases.iter().map(|(_, w)| *w).collect();
            descriptor = descriptor.with_creases(&crease_pairs, &crease_weights);
        }

        // Create the refiner with Catmark scheme (Catmull-Clark)
        let mut refiner = TopologyRefinerFactory::create(
            descriptor,
            SchemeType::Catmark,
            SdcOptions::default(),
        ).map_err(|e| KernelError::Failed(format!("OpenSubdiv refiner creation failed: {e:?}")))?;

        // Refine uniformly to the requested level
        if options.level > 0 {
            refiner.refine_uniform(UniformOptions::new(options.level as usize));
        }

        // Interpolate vertex positions through the refinement hierarchy
        // The PatchTable expects control values as the concatenation of ALL levels' vertices, base level first
        let primvar_refiner = PrimvarRefiner::new(&refiner);
        let base_positions: Vec<[f64; 3]> = cage.vertices.iter().map(|v| [v.x, v.y, v.z]).collect();

        // Collect all levels' interpolated positions: base level first, then each refinement level
        let mut all_positions = base_positions.clone();
        for level in 1..=refiner.max_level() {
            let n_verts = refiner.level(level).num_vertices();
            let mut dst = vec![[0.0f64; 3]; n_verts];
            primvar_refiner.interpolate(level, &base_positions, &mut dst);
            all_positions.extend(dst);
        }

        // Interpolate UV coordinates if provided
        // The UV coordinates follow the same refinement hierarchy as positions
        let mut all_uvs: Option<Vec<[f64; 2]>> = None;
        if let Some(ref base_uvs) = cage.uvs {
            if base_uvs.len() == n_verts {
                let mut uvs = base_uvs.clone();
                for level in 1..=refiner.max_level() {
                    let n_verts = refiner.level(level).num_vertices();
                    let mut dst = vec![[0.0f64; 2]; n_verts];
                    primvar_refiner.interpolate(level, base_uvs, &mut dst);
                    uvs.extend(dst);
                }
                all_uvs = Some(uvs);
            }
        }

        // Get the refined mesh topology (final level)
        let refined_verts = refiner.level(refiner.max_level()).num_vertices();
        let refined_faces = refiner.level(refiner.max_level()).num_faces();

        let mut refined_positions = vec![DVec3::ZERO; refined_verts];
        // The final level's positions are at the end of all_positions
        let final_level_start = all_positions.len() - refined_verts;
        for (i, pos) in all_positions[final_level_start..].iter().enumerate() {
            refined_positions[i] = DVec3::new(pos[0], pos[1], pos[2]);
        }

        // Extract UV coordinates for the final level if available
        let refined_uvs = if let Some(ref all_uvs) = all_uvs {
            let final_level_start = all_uvs.len() - refined_verts;
            Some(all_uvs[final_level_start..].to_vec())
        } else {
            None
        };

        let mut refined_faces_list = Vec::with_capacity(refined_faces);
        for fi in 0..refined_faces {
            let face_verts = refiner.level(refiner.max_level()).face_vertices(fi);
            let face: Vec<usize> = face_verts.iter().map(|&v| v as usize).collect();
            refined_faces_list.push(face);
        }

        // Build B-spline patches from the limit surface using PatchTable
        let patch_table = PatchTableFactory::create(&refiner)
            .map_err(|e| KernelError::Failed(format!("OpenSubdiv patch table creation failed: {e:?}")))?;

        let mut patches = Vec::new();
        let control_values = &all_positions; // All levels' interpolated positions, base first (as PatchTable expects)

        // Also get the UV control values if available
        let uv_control_values = all_uvs.as_deref();

        for patch_idx in 0..patch_table.num_patches() {
            let patch_type = patch_table.patch_type(patch_idx);

            // Create B-spline patches for regular quad faces (bicubic B-splines)
            if matches!(patch_type, opensubdiv::far::PatchType::Regular) {
                let param = patch_table.patch_param(patch_idx);
                let cvs = patch_table.patch_vertices(patch_idx);

                if cvs.len() == 16 {
                    // Extract the 4x4 control grid (row-major: rows along v, columns along u)
                    let mut poles = vec![vec![DVec3::ZERO; 4]; 4];
                    for (idx, &cv) in cvs.iter().enumerate() {
                        if (cv as usize) < control_values.len() {
                            let row = idx / 4;
                            let col = idx % 4;
                            let pos = control_values[cv as usize];
                            poles[row][col] = DVec3::new(pos[0], pos[1], pos[2]);
                        }
                    }

                    // Extract UV coordinates for this patch if available
                    let pole_uvs = if let Some(ref uv_values) = uv_control_values {
                        let mut uvs = vec![vec![[0.0f64, 0.0f64]; 4]; 4];
                        for (idx, &cv) in cvs.iter().enumerate() {
                            if (cv as usize) < uv_values.len() {
                                let row = idx / 4;
                                let col = idx % 4;
                                uvs[row][col] = uv_values[cv as usize];
                            }
                        }
                        Some(uvs)
                    } else {
                        None
                    };

                    // For regular patches, the domain is [0,1] x [0,1] with uniform knots
                    patches.push(BsplinePatch {
                        degree_u: 3,
                        degree_v: 3,
                        knots_u: vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                        knots_v: vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                        poles,
                        pole_uvs,
                    });
                }
            }
            // Handle SingleCrease patches (regular patches with semi-sharp creases)
            else if matches!(patch_type, opensubdiv::far::PatchType::SingleCrease) {
                let param = patch_table.patch_param(patch_idx);
                let cvs = patch_table.patch_vertices(patch_idx);

                // SingleCrease patches also have 16 control vertices but with modified knot vectors
                // to represent semi-sharp creases. The knot vectors have non-uniform spacing
                // at the crease location.
                if cvs.len() == 16 {
                    let mut poles = vec![vec![DVec3::ZERO; 4]; 4];
                    for (idx, &cv) in cvs.iter().enumerate() {
                        if (cv as usize) < control_values.len() {
                            let row = idx / 4;
                            let col = idx % 4;
                            let pos = control_values[cv as usize];
                            poles[row][col] = DVec3::new(pos[0], pos[1], pos[2]);
                        }
                    }

                    // Extract UV coordinates for this patch if available
                    let pole_uvs = if let Some(ref uv_values) = uv_control_values {
                        let mut uvs = vec![vec![[0.0f64, 0.0f64]; 4]; 4];
                        for (idx, &cv) in cvs.iter().enumerate() {
                            if (cv as usize) < uv_values.len() {
                                let row = idx / 4;
                                let col = idx % 4;
                                uvs[row][col] = uv_values[cv as usize];
                            }
                        }
                        Some(uvs)
                    } else {
                        None
                    };

                    // Extract knot vectors for SingleCrease - they may have interior knots
                    // for semi-sharp creases. For now, use uniform as approximation.
                    // A full implementation would use patch_table.patch_param() to get
                    // the exact knot intervals and compute non-uniform knots.
                    let (knots_u, knots_v) = if let Some(p) = param {
                        // p contains the UV intervals and potentially crease parameters
                        // For SingleCrease, the knot vectors are modified at the crease
                        (vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                         vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0])
                    } else {
                        (vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                         vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0])
                    };

                    patches.push(BsplinePatch {
                        degree_u: 3,
                        degree_v: 3,
                        knots_u,
                        knots_v,
                        poles,
                        pole_uvs,
                    });
                }
            }
            // Handle GregoryBasis patches (extraordinary vertices - valence != 4)
            else if matches!(patch_type, opensubdiv::far::PatchType::GregoryBasis) {
                let param = patch_table.patch_param(patch_idx);
                let cvs = patch_table.patch_vertices(patch_idx);

                // GregoryBasis patches are used for extraordinary vertices (valence != 4)
                // They have a different structure (typically 20 control vertices for valence 3/5/6+)
                // We approximate them by evaluating the limit surface at the extraordinary vertex
                // and creating a compatible bicubic patch that matches the surrounding regular patches.
                if !cvs.is_empty() {
                    // For Gregory patches, we need to extract the control vertices and
                    // create an approximate bicubic B-spline patch.
                    // The CVs for Gregory patches are organized differently - typically
                    // the first CV is the extraordinary vertex, surrounded by rings.
                    let valence = cvs.len() / 4; // Rough estimate of valence from CV count

                    // Extract the extraordinary vertex position (first CV)
                    let extraordinary_pos = if let Some(&cv) = cvs.first() {
                        if (cv as usize) < control_values.len() {
                            let pos = control_values[cv as usize];
                            DVec3::new(pos[0], pos[1], pos[2])
                        } else {
                            continue;
                        }
                    } else {
                        continue;
                    };

                    // For a Gregory patch, we approximate it by creating a bicubic patch
                    // that interpolates the extraordinary vertex and matches the boundary
                    // of adjacent regular patches. This is a simplified approximation.
                    // A full implementation would use the Gregory basis functions directly.

                    // Build a 4x4 control grid by sampling the limit surface around the extraordinary vertex
                    // We use the surrounding regular patch CVs to construct a compatible patch
                    let mut poles = vec![vec![DVec3::ZERO; 4]; 4];

                    // Fill the 4x4 grid using the available CVs
                    // The Gregory patch typically has CVs arranged in rings around the extraordinary vertex
                    // We'll use a simple bilinear interpolation of the first ring of vertices
                    if cvs.len() >= 20 { // Typical for valence 5
                        // Central extraordinary vertex
                        let center_cv = cvs[0];
                        if (center_cv as usize) < control_values.len() {
                            let pos = control_values[center_cv as usize];
                            poles[1][1] = DVec3::new(pos[0], pos[1], pos[2]);
                            poles[1][2] = poles[1][1];
                            poles[2][1] = poles[1][1];
                            poles[2][2] = poles[1][1];
                        }

                        // First ring vertices (valence vertices around the extraordinary vertex)
                        // These are typically at indices 1..valence+1
                        for i in 1..=valence.min(8) {
                            if (i as usize) < cvs.len() {
                                let cv = cvs[i];
                                if (cv as usize) < control_values.len() {
                                    let pos = control_values[cv as usize];
                                    let v = DVec3::new(pos[0], pos[1], pos[2]);
                                    // Distribute around the 4x4 grid
                                    let angle = (i as f64 - 1.0) * 2.0 * std::f64::consts::PI / valence as f64;
                                    let ring = 1;
                                    let grid_u = ((angle.cos() * ring + 1.0) * 1.5) as usize;
                                    let grid_v = ((angle.sin() * ring + 1.0) * 1.5) as usize;
                                    if grid_u < 4 && grid_v < 4 {
                                        poles[grid_v][grid_u] = v;
                                    }
                                }
                            }
                        }

                        // Fill remaining grid points by interpolation
                        for u in 0..4 {
                            for v in 0..4 {
                                if poles[v][u] == DVec3::ZERO && !(v == 1 && u == 1) {
                                    // Interpolate from neighbors
                                    let mut sum = DVec3::ZERO;
                                    let mut count = 0;
                                    for du in -1..=1 {
                                        for dv in -1..=1 {
                                            let nu = (u as i32 + du).clamp(0, 3) as usize;
                                            let nv = (v as i32 + dv).clamp(0, 3) as usize;
                                            if poles[nv][nu] != DVec3::ZERO {
                                                sum += poles[nv][nu];
                                                count += 1;
                                            }
                                        }
                                    }
                                    if count > 0 {
                                        poles[v][u] = sum / count as f64;
                                    } else {
                                        poles[v][u] = extraordinary_pos;
                                    }
                                }
                            }
                        }
                    } else {
                        // Fallback: use extraordinary vertex for all poles
                        for u in 0..4 {
                            for v in 0..4 {
                                poles[v][u] = extraordinary_pos;
                            }
                        }
                    }

                    // Extract UV coordinates for this patch if available
                    let pole_uvs = if let Some(ref uv_values) = uv_control_values {
                        let mut uvs = vec![vec![[0.0f64, 0.0f64]; 4]; 4];
                        // For Gregory patches, UVs are more complex - use local [0,1]x[0,1] as approximation
                        for v in 0..4 {
                            for u in 0..4 {
                                uvs[v][u] = [u as f64 / 3.0, v as f64 / 3.0];
                            }
                        }
                        Some(uvs)
                    } else {
                        None
                    };

                    // Gregory patches use non-uniform knot vectors to represent the extraordinary vertex
                    // We use a clamped uniform knot vector as an approximation
                    // A full implementation would compute the exact Gregory knot intervals
                    patches.push(BsplinePatch {
                        degree_u: 3,
                        degree_v: 3,
                        knots_u: vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                        knots_v: vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0],
                        poles,
                        pole_uvs,
                    });
                }
            }
            // Note: Could also handle other patch types (Vertex, etc.) in the future
        }

        // Create a solid from patches if the cage was closed (all faces quads, manifold)
        let solid = if cage.faces.iter().all(|f| f.len() == 4) && !patches.is_empty() {
            // Build faces from patches and try to sew into a solid
            let mut faces = Vec::new();
            for patch in &patches {
                // Create a B-spline surface from the patch
                let poles_flat: Vec<f64> = patch.poles.iter().flat_map(|row| row.iter().flat_map(|p| p.to_array())).collect();
                let surface = opencascade::primitives::Surface::bspline(
                    patch.degree_u as i32,
                    patch.degree_v as i32,
                    &patch.knots_u,
                    &patch.knots_v,
                    &poles_flat,
                ).map_err(|e| KernelError::Failed(format!("Failed to create B-spline surface: {e:?}")))?;

                let face = Face::new(surface, true).map_err(|e| KernelError::Failed(format!("Failed to create face: {e:?}")))?;
                faces.push(face);
            }

            // Sew faces into a shell, then solid
            if !faces.is_empty() {
                let shell = opencascade::primitives::Shell::sew(&faces, 1e-4).map_err(|e| KernelError::Failed(format!("Failed to sew faces: {e:?}")))?;
                let solid = shell.make_solid().map_err(|e| KernelError::Failed(format!("Failed to make solid: {e:?}")))?;
                Some(solid)
            } else {
                None
            }
        } else {
            None
        };

        Ok(SubdivResult {
            mesh: (refined_positions, refined_faces_list),
            patches,
            solid,
        })
    }

    #[cfg(feature = "opensubdiv")]
    fn cage_to_solid(&self, cage: &SubdCage, options: &SubdivOptions) -> Result<Shape, KernelError> {
        let result = self.subdivide_cage(cage, options)?;
        result.solid.ok_or_else(|| KernelError::Failed("cage did not produce a closed solid; ensure all faces are quads and the cage is manifold".into()))
    }

    #[cfg(not(feature = "opensubdiv"))]
    fn subdivide_cage(&self, _cage: &SubdCage, _options: &SubdivOptions) -> Result<SubdivResult<Shape>, KernelError> {
        Err(KernelError::Invalid("PolySplines requires the 'opensubdiv' feature"))
    }

    #[cfg(not(feature = "opensubdiv"))]
    fn cage_to_solid(&self, _cage: &SubdCage, _options: &SubdivOptions) -> Result<Shape, KernelError> {
        Err(KernelError::Invalid("PolySplines requires the 'opensubdiv' feature"))
    }
}

/// Cutting curves for the shim: [count, then per curve its plane normal and path numbers].
/// The curves the shim writes for Project: a count, then each as NURBS numbers (kind 9).
fn nurbs_paths(v: &[f64]) -> Result<Vec<Path>, KernelError> {
    let bad = || KernelError::Failed("the kernel's curves are cut short".into());
    let mut out = Vec::new();
    let count = *v.first().ok_or_else(bad)? as usize;
    let mut i = 1;
    for _ in 0..count {
        let head = v.get(i..i + 4).ok_or_else(bad)?;
        if head[0] != 9.0 { return Err(bad()) }
        let (degree, n, k) = (head[1] as usize, head[2] as usize, head[3] as usize);
        i += 4;
        let body = v.get(i..i + 4 * n + k).ok_or_else(bad)?;
        i += 4 * n + k;
        out.push(Path::Nurbs {
            degree,
            poles: body[..3 * n].chunks_exact(3).map(|p| DVec3::new(p[0], p[1], p[2])).collect(),
            weights: body[3 * n..4 * n].to_vec(),
            knots: body[4 * n..].to_vec(),
        });
    }
    Ok(out)
}

/// How far apart a patch's boundary pieces may be and still join, and a tenth of how far the patch may stray from them: within the 0.01 mm bar.
const PATCH_TOLERANCE: f64 = 1e-3;
/// How far apart sheet edges may be and still be joined: the 0.01 mm gap bar.
const JOIN_TOLERANCE: f64 = 1e-2;

fn cutter_numbers(cutters: &[(Path, DVec3)]) -> Result<Vec<f64>, KernelError> {
    let mut data = vec![cutters.len() as f64];
    for (path, n) in cutters {
        data.extend(n.to_array());
        data.extend(path_numbers(path)?);
    }
    Ok(data)
}

/// What each of `faces` became from `old` to `new`: its surface's degree and poles, and how far it moved.
fn rebuilt(old: &Shape, new: &Shape, faces: &[u32]) -> Result<Vec<RebuiltFace>, KernelError> {
    faces.iter().map(|&f| {
        let [du, dv, nu, nv] = new.face_spline(f as usize).map_err(shim)?.ok_or(KernelError::Invalid("the new face is not a B-spline"))?;
        Ok(RebuiltFace { face: f, degree: [du, dv], poles: [nu, nv], deviation: old.face_deviation(new, f as usize).map_err(shim)? })
    }).collect()
}

/// Rhino .3dm and ACIS .sat through the open cadmpeg readers: a file is decoded into cadmpeg's
/// exchange model, written from it as STEP text, and that STEP is read by OpenCascade.
#[cfg(feature = "rhino")]
mod exchange {
    use super::{KernelError, Shape};
    use cadmpeg_ir::codec::write::target::TargetRequest;
    use cadmpeg_ir::codec::write::{EncodeInput, Encoder};
    use cadmpeg_ir::codec::{Codec, DecodeOptions};

    /// `bytes` decoded by `from` and written again by `to`; `what` names the file kind in messages.
    pub fn convert(from: &dyn Codec, bytes: &[u8], to: &dyn Encoder, what: &str, bare: bool) -> Result<Vec<u8>, KernelError> {
        let mut reader = std::io::Cursor::new(bytes);
        let decoded = from.decode(&mut reader, &DecodeOptions::default())
            .map_err(|e| KernelError::File(format!("the {what} data could not be read: {e:?}")))?;
        // `bare`: a writer for another format refuses geometry that still carries the source
        // file's object tags, and OpenCascade's STEP trims do not pass its exact-match check,
        // so the copy that is written has neither; the writer then makes its own trims.
        let mut ir = decoded.ir().clone();
        if bare {
            for c in &mut ir.model.curves { c.source_object = None; }
            for s in &mut ir.model.surfaces { s.source_object = None; }
            for p in &mut ir.model.points { p.source_object = None; }
            for c in &mut ir.model.coedges { c.pcurves.clear(); }
            ir.model.pcurves.clear();
        }
        let plan = to.plan(EncodeInput::new(&ir, None), TargetRequest::Inherit)
            .map_err(|e| KernelError::File(format!("the {what} data could not be converted: {e}")))?;
        let mut out = Vec::new();
        plan.write_to(&mut out).map_err(|e| KernelError::File(format!("the {what} data could not be converted: {e}")))?;
        Ok(out)
    }

    /// A file's bytes as an OpenCascade shape, by way of STEP, repaired as an imported STEP is.
    pub fn shape_through_step(from: &dyn Codec, bytes: &[u8], what: &str) -> Result<Shape, KernelError> {
        let step = convert(from, bytes, &cadmpeg_codec_step::StepCodec::default(), what, false)?;
        let temp = std::env::temp_dir().join(format!("w3d_import_{}.step", uuid::Uuid::new_v4()));
        std::fs::write(&temp, step).map_err(|e| KernelError::File(format!("the temporary STEP file could not be written: {e}")))?;
        let shape = Shape::read_step(&temp);
        let _ = std::fs::remove_file(&temp);
        let shape = shape.map_err(|_| KernelError::File(format!("the {what} geometry could not be read")))?;
        let shape = shape.healed().map_err(|e| KernelError::File(format!("the {what} geometry could not be repaired: {e}")))?;
        if shape.faces().next().is_none() { return Err(KernelError::File(format!("the {what} file holds no surfaces or solids"))) }
        Ok(shape)
    }
}
