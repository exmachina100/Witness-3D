//! The model: named bodies plus whole-document undo, after Plasticity's GeometryDatabase and
//! History mementos (src/editor/History.ts:19-33). Solids are immutable once made, so a snapshot
//! is just a list of shared pointers and undo costs no geometry work.
//!
//! Every face and edge also carries a [`Ref`]: a document-wide id that survives operations. Face
//! and edge *numbers* are just positions in one version of a body; when a fillet or boolean
//! rebuilds the body, the kernel's [`History`] says which new faces and edges came from which old
//! ones, and they inherit the old refs. A selection, or a proposal that names edges, is kept as
//! refs and turned back into numbers against whatever version of the body is current.

use std::collections::BTreeMap;
use std::rc::Rc;

use glam::DVec3;
use serde::{Deserialize, Serialize};

use crate::blend::{blend, BlendParams};
use crate::extrude::{extrude, ExtrudeMany, ExtrudeParams, ExtrudeResult, Operation};
use crate::form::{form, match_faces_grow, offset_faces_grow, FormKind, FormParams, Grow};
use crate::solids::{ArraySpec, Primitive};
use crate::{BooleanOp, Material, Materials, Extent, FaceRebuild, Frame, History, Kernel, KernelError, Motion, Path, Profile, RebuiltFace, Segment, SheetExtension, SheetLimit, SubdCage, SubdivOptions, Traced};

/// Length unit of every coordinate in a document. Fixed for now; stored in files so a later
/// version can convert.
pub const UNITS: &str = "mm";
/// Distance under which two points count as the same, in [`UNITS`]. OpenCascade's own default.
pub const TOLERANCE: f64 = 1e-7;

pub type BodyId = u32;

/// A persistent face or edge id, unique within a document. Pieces split from one face or edge
/// share its ref; faces and edges an operation creates get fresh ones.
pub type Ref = u64;

/// The refs of a body's faces and edges, indexed by face and edge number.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Refs {
    pub faces: Vec<Ref>,
    pub edges: Vec<Ref>,
}

impl Refs {
    /// The current numbers of the edges carrying any of `refs`.
    pub fn edges_with(&self, refs: &[Ref]) -> Vec<u32> {
        (0..self.edges.len() as u32).filter(|&i| refs.contains(&self.edges[i as usize])).collect()
    }
    pub fn faces_with(&self, refs: &[Ref]) -> Vec<u32> {
        (0..self.faces.len() as u32).filter(|&i| refs.contains(&self.faces[i as usize])).collect()
    }
}

pub type CurveId = u32;

/// A Loft or Sweep guide: a drawn curve, or a curve given whole (a body edge picked as a guide).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum GuideRef { Drawn(CurveId), Shape(Curve) }

impl From<CurveId> for GuideRef {
    fn from(id: CurveId) -> Self { GuideRef::Drawn(id) }
}

/// How a face is formed whole (Revolve or Sweep of a curved face).
#[derive(Clone, Debug)]
pub enum FaceForm {
    Revolve { axis_point: DVec3, axis_dir: DVec3, angle: f64 },
    Sweep { path: Path },
}

/// What a Revolve, Loft or Sweep needs besides its regions.
#[derive(Clone, Debug)]
pub enum FormRequest {
    Revolve { axis_point: DVec3, axis_dir: DVec3, angle: f64, thickness: f64 },
    Loft,
    /// Sweep along the curve `path`.
    Sweep { path: CurveId, twist: f64, scale: f64 },
    /// Loft whose sides run along the `guides` curves.
    LoftGuided { guides: Vec<GuideRef> },
    /// Sweep along `path` following the `guides` curves (any number; past two the sections bend onto the rest) by `method`, held by `align`.
    SweepGuided { path: CurveId, guides: Vec<GuideRef>, round: bool, method: crate::form::GuideMethod, align: crate::form::Alignment },
    /// SubD Cage: convert a subdivision control cage to a NURBS solid.
    Subd { cage: SubdCage, options: SubdivOptions },
}

/// A planar curve drawn on a construction plane (Plasticity's Line, Rectangle and Circle). A closed
/// one bounds a region that Extrude can turn into a solid. Points are in the plane's coordinates.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Curve {
    pub origin: [f64; 3],
    pub x: [f64; 3],
    pub normal: [f64; 3],
    #[serde(flatten)]
    pub shape: CurveShape,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum CurveShape {
    Polyline { points: Vec<[f64; 2]>, closed: bool },
    Circle { center: [f64; 2], radius: f64 },
    /// A smooth curve through the points (Plasticity's Spline Curve).
    Spline { points: Vec<[f64; 2]>, closed: bool },
    /// A circular arc from `start` through `mid` to `end` (Three Point and Center Point Arc).
    Arc { start: [f64; 2], mid: [f64; 2], end: [f64; 2] },
    /// An ellipse around `center`, its radius along `major` the length of `major` and `minor` across
    /// it (Plasticity's Center and Three Point Ellipse).
    Ellipse { center: [f64; 2], major: [f64; 2], minor: f64 },
    /// Open lines, arcs and splines joined end to end (Plasticity's Join Curves).
    Contour { pieces: Vec<CurveShape> },
    /// A helix (Plasticity's Spiral) up the plane's normal from its origin: `turns` turns of
    /// `radius` over `length`, starting along the plane's x; `left` turns it the other way.
    Spiral { radius: f64, length: f64, turns: f64, #[serde(default)] left: bool },
    /// A curve shaped by control points it need not pass through (Plasticity's Control Point Curve).
    Cv { points: Vec<[f64; 2]>, closed: bool },
    /// A NURBS curve, free in space: its poles as (x, y, height up the normal) in the plane's
    /// coordinates, a weight each, and `poles + degree + 1` knots repeated as often as they occur.
    /// What Project makes; it lies in the plane when every height is zero.
    Nurbs { degree: usize, poles: Vec<[f64; 3]>, weights: Vec<f64>, knots: Vec<f64> },
}

impl Curve {
    pub fn frame(&self) -> Frame { Frame::new(DVec3::from_array(self.origin), DVec3::from_array(self.x), DVec3::from_array(self.normal)) }

    /// The region inside the curve, if it is closed.
    pub fn profile(&self) -> Option<Profile> {
        match &self.shape {
            CurveShape::Polyline { points, closed: true } if points.len() >= 3 => Some(Profile::Polygon(points.iter().map(|p| (p[0], p[1])).collect())),
            CurveShape::Circle { center, radius } => Some(Profile::Circle { center: (center[0], center[1]), radius: *radius }),
            CurveShape::Spline { points, closed: true } if points.len() >= 3 => Some(Profile::Spline(points.iter().map(|p| (p[0], p[1])).collect())),
            CurveShape::Cv { points, closed: true } if points.len() >= 3 => Some(Profile::Cv(points.iter().map(|p| (p[0], p[1])).collect())),
            CurveShape::Ellipse { center, major, minor } => Some(Profile::Ellipse { center: (center[0], center[1]), major: (major[0], major[1]), minor: *minor }),
            CurveShape::Nurbs { degree, poles, weights, knots } if Self::flat_loop(poles) => Some(Profile::Nurbs {
                degree: *degree, poles: poles.iter().map(|p| (p[0], p[1])).collect(), weights: weights.clone(), knots: knots.clone(),
            }),
            CurveShape::Contour { pieces } if crate::join::loops(pieces) => {
                let pts = |p: &Vec<[f64; 2]>| p.iter().map(|q| (q[0], q[1])).collect();
                Some(Profile::Contour(pieces.iter().map(|p| match p {
                    CurveShape::Polyline { points, .. } => Segment::Line(pts(points)),
                    CurveShape::Spline { points, .. } => Segment::Spline(pts(points)),
                    CurveShape::Arc { start, mid, end } => Segment::Arc((start[0], start[1]), (mid[0], mid[1]), (end[0], end[1])),
                    _ => unreachable!("checked when the contour was added"),
                }).collect()))
            }
            _ => None,
        }
    }

    /// The curve in model space, as a path to sweep along.
    pub fn path(&self) -> Path { Self::path_of(&self.frame(), &self.shape) }

    /// Whether NURBS poles close up and lie in their plane, bounding a region.
    fn flat_loop(poles: &[[f64; 3]]) -> bool {
        let (Some(a), Some(b)) = (poles.first(), poles.last()) else { return false };
        poles.len() >= 3 && poles.iter().all(|p| p[2].abs() < 1e-7) && (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-7
    }

    /// A kernel's NURBS path as a curve. It lies in its own plane when it is flat (normal facing
    /// back against `dir`, the way it was projected); otherwise its plane is square to `dir`.
    pub fn from_nurbs(path: &Path, dir: DVec3) -> Result<Curve, KernelError> {
        let Path::Nurbs { degree, poles, weights, knots } = path else { return Err(KernelError::Invalid("not a NURBS curve")) };
        let first = *poles.first().ok_or(KernelError::Invalid("a curve needs poles"))?;
        let size = poles.iter().map(|p| (*p - first).length()).fold(0.0, f64::max).max(1.0);
        let back = -dir.try_normalize().ok_or(KernelError::Invalid("the projection has no direction"))?;
        // The plane through the first pole, the farthest from it and the one farthest off that line.
        let far = poles.iter().copied().max_by(|a, b| (*a - first).length().total_cmp(&(*b - first).length())).unwrap();
        let side = poles.iter().map(|p| (far - first).cross(*p - first)).max_by(|a, b| a.length().total_cmp(&b.length())).unwrap();
        let normal = side.try_normalize()
            .filter(|n| poles.iter().all(|p| (*p - first).dot(*n).abs() < 1e-9 * size))
            .map(|n| if n.dot(back) < 0.0 { -n } else { n })
            .filter(|n| n.dot(back).abs() > 1e-9)
            .unwrap_or(back);
        let x = (far - first).try_normalize().filter(|x| x.cross(normal).length() > 1e-6)
            .unwrap_or_else(|| normal.any_orthonormal_vector());
        let f = Frame::new(first, x, normal);
        let local = |p: DVec3| { let d = p - f.origin; [d.dot(f.x), d.dot(f.y()), d.dot(f.normal)] };
        let mut poles: Vec<[f64; 3]> = poles.iter().map(|p| local(*p)).collect();
        // Flat curves are flat exactly, so they bound regions.
        if poles.iter().all(|p| p[2].abs() < 1e-9 * size) { for p in &mut poles { p[2] = 0.0 } }
        let c = Curve {
            origin: f.origin.to_array(), x: f.x.to_array(), normal: f.normal.to_array(),
            shape: CurveShape::Nurbs { degree: *degree, poles, weights: weights.clone(), knots: knots.clone() },
        };
        c.check()?;
        Ok(c)
    }

    fn path_of(f: &Frame, shape: &CurveShape) -> Path {
        let f = *f;
        match shape {
            CurveShape::Polyline { points, closed } => Path::Polyline { points: points.iter().map(|p| f.point((p[0], p[1]))).collect(), closed: *closed },
            CurveShape::Circle { center, radius } => Path::Circle { center: f.point((center[0], center[1])), normal: f.normal, radius: *radius },
            CurveShape::Spline { points, closed } => Path::Spline { points: points.iter().map(|p| f.point((p[0], p[1]))).collect(), closed: *closed },
            CurveShape::Arc { start, mid, end } => Path::Arc { start: f.point((start[0], start[1])), mid: f.point((mid[0], mid[1])), end: f.point((end[0], end[1])) },
            CurveShape::Ellipse { center, major, minor } => Path::Ellipse { center: f.point((center[0], center[1])), normal: f.normal, major: f.point((major[0], major[1])) - f.origin, minor: *minor },
            CurveShape::Contour { pieces } => Path::Contour(pieces.iter().map(|p| Self::path_of(&f, p)).collect()),
            CurveShape::Cv { points, closed } => Path::Cv { points: points.iter().map(|p| f.point((p[0], p[1]))).collect(), closed: *closed },
            CurveShape::Nurbs { degree, poles, weights, knots } => Path::Nurbs {
                degree: *degree,
                poles: poles.iter().map(|p| f.point((p[0], p[1])) + f.normal * p[2]).collect(),
                weights: weights.clone(),
                knots: knots.clone(),
            },
            CurveShape::Spiral { radius, length, turns, left } => Path::Spiral { origin: f.origin, axis: f.normal, x: f.x, radius: *radius, length: *length, turns: *turns, left: *left },
        }
    }

    fn check(&self) -> Result<(), KernelError> {
        let finite = |a: &[f64]| a.iter().all(|v| v.is_finite());
        if !finite(&self.origin) || !finite(&self.x) || !finite(&self.normal) { return Err(KernelError::Invalid("the curve's plane is not valid")) }
        let (x, n) = (DVec3::from_array(self.x), DVec3::from_array(self.normal));
        if n.length() < 1e-9 || x.cross(n).length() < 1e-9 { return Err(KernelError::Invalid("the curve's plane is not valid")) }
        Self::check_shape(&self.shape)
    }

    fn check_shape(shape: &CurveShape) -> Result<(), KernelError> {
        let finite = |a: &[f64]| a.iter().all(|v| v.is_finite());
        match shape {
            CurveShape::Polyline { points, closed } => {
                if points.len() < 2 || (*closed && points.len() < 3) { return Err(KernelError::Invalid("a line needs two points, a closed one three")) }
                if !points.iter().all(|p| finite(p)) { return Err(KernelError::Invalid("a point is not a number")) }
            }
            CurveShape::Circle { center, radius } => {
                if !finite(center) || !(*radius > 0.0) || !radius.is_finite() { return Err(KernelError::Invalid("the circle's radius must be greater than zero")) }
            }
            CurveShape::Spline { points, closed } => {
                if points.len() < 2 || (*closed && points.len() < 3) { return Err(KernelError::Invalid("a curve needs two points, a closed one three")) }
                if !points.iter().all(|p| finite(p)) { return Err(KernelError::Invalid("a point is not a number")) }
                if points.windows(2).any(|w| (w[0][0] - w[1][0]).hypot(w[0][1] - w[1][1]) < 1e-6) { return Err(KernelError::Invalid("two points of the curve are in the same place")) }
            }
            CurveShape::Arc { start, mid, end } => {
                if !finite(start) || !finite(mid) || !finite(end) { return Err(KernelError::Invalid("a point is not a number")) }
                let cross = (mid[0] - start[0]) * (end[1] - start[1]) - (mid[1] - start[1]) * (end[0] - start[0]);
                if cross.abs() < 1e-9 { return Err(KernelError::Invalid("the three points of an arc must not lie on a line")) }
            }
            CurveShape::Ellipse { center, major, minor } => {
                if !finite(center) || !finite(major) { return Err(KernelError::Invalid("a point is not a number")) }
                if !(major[0].hypot(major[1]) > 1e-9) || !(*minor > 1e-9) || !minor.is_finite() { return Err(KernelError::Invalid("an ellipse needs two radii greater than zero")) }
            }
            CurveShape::Cv { points, closed } => {
                if points.len() < 2 || (*closed && points.len() < 3) { return Err(KernelError::Invalid("a curve needs two control points, a closed one three")) }
                if !points.iter().all(|p| finite(p)) { return Err(KernelError::Invalid("a point is not a number")) }
            }
            CurveShape::Contour { pieces } => {
                if pieces.is_empty() { return Err(KernelError::Invalid("a contour needs a piece")) }
                for p in pieces {
                    if crate::join::ends(p).is_none() { return Err(KernelError::Invalid("a contour is made of lines, arcs and splines with two ends")) }
                    Self::check_shape(p)?;
                }
                for w in pieces.windows(2) {
                    let (a, b) = (crate::join::ends(&w[0]).unwrap().1, crate::join::ends(&w[1]).unwrap().0);
                    if (a[0] - b[0]).hypot(a[1] - b[1]) > crate::join::MEET { return Err(KernelError::Invalid("the pieces of a contour must meet end to end")) }
                }
            }
            CurveShape::Nurbs { degree, poles, weights, knots } => {
                let (d, n) = (*degree, poles.len());
                if d < 1 || n < d + 1 || weights.len() != n || knots.len() != n + d + 1 { return Err(KernelError::Invalid("a NURBS curve's knots and weights do not match its poles")) }
                if !poles.iter().all(|p| finite(p)) || !finite(knots) { return Err(KernelError::Invalid("a point is not a number")) }
                if !weights.iter().all(|w| w.is_finite() && *w > 0.0) { return Err(KernelError::Invalid("a NURBS curve's weights must be positive")) }
                if knots.windows(2).any(|w| w[1] < w[0]) || knots[n] - knots[d] < 1e-12 { return Err(KernelError::Invalid("a NURBS curve's knots must increase")) }
            }
            CurveShape::Spiral { radius, length, turns, .. } => {
                let ok = |v: f64| v.is_finite() && v > 1e-9;
                if !ok(*radius) || !ok(*length) || !ok(*turns) { return Err(KernelError::Invalid("a spiral needs a radius, a length and turns greater than zero")) }
            }
        }
        Ok(())
    }
}

struct Body<S> {
    solid: S,
    refs: Refs,
}

struct Snapshot<S> {
    bodies: BTreeMap<BodyId, Rc<Body<S>>>,
    next_id: BodyId,
    next_ref: Ref,
    curves: BTreeMap<CurveId, Rc<Curve>>,
    next_curve: CurveId,
}

impl<S> Clone for Snapshot<S> {
    fn clone(&self) -> Self {
        Snapshot { bodies: self.bodies.clone(), next_id: self.next_id, next_ref: self.next_ref, curves: self.curves.clone(), next_curve: self.next_curve }
    }
}

impl<S> Snapshot<S> {
    fn empty(next_id: BodyId, next_ref: Ref) -> Self {
        Snapshot { bodies: BTreeMap::new(), next_id, next_ref, curves: BTreeMap::new(), next_curve: 1 }
    }
}

pub struct Document<K: Kernel> {
    pub kernel: K,
    state: Snapshot<K::Solid>,
    undo: Vec<Snapshot<K::Solid>>,
    redo: Vec<Snapshot<K::Solid>>,
    revision: u64,
    /// What the app keeps with the document and the kernel never reads (groups, hidden and locked
    /// bodies, materials), saved in the file as it is.
    pub app_state: Option<serde_json::Value>,
    /// Copy with Placement's bodies, kept apart from the document and its undo history so they can
    /// be pasted into another file opened in this one.
    clipboard: Vec<K::Solid>,
    /// Each body's last fillet or chamfer preview, kept so its seams can be measured before it is
    /// committed (the fillet seam readout). Not part of the document or its undo history.
    pub ghosts: std::collections::HashMap<BodyId, K::Solid>,
}

impl<K: Kernel> Document<K> {
    pub fn new(kernel: K) -> Self {
        Document { kernel, state: Snapshot::empty(1, 1), undo: vec![], redo: vec![], revision: 0, app_state: None, clipboard: vec![], ghosts: Default::default() }
    }

    pub fn ids(&self) -> Vec<BodyId> { self.state.bodies.keys().copied().collect() }
    pub fn get(&self, id: BodyId) -> Option<&K::Solid> { self.state.bodies.get(&id).map(|b| &b.solid) }
    pub fn refs(&self, id: BodyId) -> Option<&Refs> { self.state.bodies.get(&id).map(|b| &b.refs) }

    /// Changes with every edit, undo and redo, so a proposal made against one version of the
    /// document can tell it is stale.
    pub fn revision(&self) -> u64 { self.revision }

    /// Forget undo and redo, e.g. after loading a file or seeding a new document.
    pub fn clear_history(&mut self) {
        self.undo.clear();
        self.redo.clear();
    }

    fn checkpoint(&mut self) {
        self.undo.push(self.state.clone());
        self.redo.clear();
        self.revision += 1;
    }

    fn fresh(&mut self, n: usize) -> Vec<Ref> {
        let start = self.state.next_ref;
        self.state.next_ref += n as u64;
        (start..start + n as u64).collect()
    }

    /// Refs for a solid nothing is known about: all new.
    fn new_refs(&mut self, solid: &K::Solid) -> Refs {
        let (f, e) = (self.kernel.face_count(solid), self.kernel.edge_count(solid));
        Refs { faces: self.fresh(f), edges: self.fresh(e) }
    }

    /// Refs for `solid`, made from the body whose refs are `old` by an operation with `history`.
    /// A face or edge inherits the ref of its first source in the body; anything else is new.
    fn traced_refs(&mut self, solid: &K::Solid, old: &Refs, history: &History) -> Refs {
        let (nf, ne) = (self.kernel.face_count(solid), self.kernel.edge_count(solid));
        let mut faces: Vec<Option<Ref>> = vec![None; nf];
        let mut edges: Vec<Option<Ref>> = vec![None; ne];
        for &(from, to) in &history.faces[0] {
            if let (Some(slot), Some(&r)) = (faces.get_mut(to as usize), old.faces.get(from as usize)) { slot.get_or_insert(r); }
        }
        for &(from, to) in &history.edges[0] {
            if let (Some(slot), Some(&r)) = (edges.get_mut(to as usize), old.edges.get(from as usize)) { slot.get_or_insert(r); }
        }
        let faces = faces.into_iter().map(|r| r.unwrap_or_else(|| self.fresh(1)[0])).collect();
        let edges = edges.into_iter().map(|r| r.unwrap_or_else(|| self.fresh(1)[0])).collect();
        Refs { faces, edges }
    }

    pub fn add(&mut self, solid: K::Solid) -> BodyId {
        self.checkpoint();
        let id = self.state.next_id;
        self.state.next_id += 1;
        let refs = self.new_refs(&solid);
        self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
        id
    }

    /// An imported shape added as one undoable step: each separate solid and free sheet in it as a
    /// body of its own (a shape that is all one piece as one body). Returns the new ids, in order.
    pub fn add_pieces(&mut self, solid: K::Solid) -> Vec<BodyId> {
        let pieces = match self.kernel.unjoin(&solid, false) {
            Ok(p) if p.len() > 1 => p,
            _ => vec![solid],
        };
        self.checkpoint();
        pieces.into_iter().map(|p| self.add_unrecorded(p)).collect()
    }

    pub fn remove(&mut self, id: BodyId) -> bool {
        if !self.state.bodies.contains_key(&id) { return false }
        self.checkpoint();
        self.state.bodies.remove(&id);
        true
    }

    /// A live result made again by a command that only makes new bodies: body `into` takes the
    /// shape of body `from`, which goes, in one undo step.
    pub fn adopt_body(&mut self, into: BodyId, from: BodyId) -> Result<(), KernelError> {
        if into == from || !self.state.bodies.contains_key(&into) || !self.state.bodies.contains_key(&from) {
            return Err(KernelError::Invalid("that body no longer exists"));
        }
        self.checkpoint();
        if let Some(b) = self.state.bodies.remove(&from) { self.state.bodies.insert(into, b); }
        Ok(())
    }

    /// The next id [`Document::add`] will hand out; saved so ids survive a reopen.
    pub fn next_id(&self) -> BodyId { self.state.next_id }
    pub fn next_ref(&self) -> Ref { self.state.next_ref }

    /// Replace everything, e.g. when opening a file. History starts empty. Bodies without refs
    /// get new ones.
    pub fn replace_all(&mut self, bodies: impl IntoIterator<Item = (BodyId, K::Solid, Option<Refs>)>, next_id: BodyId, next_ref: Ref) {
        self.state = Snapshot::empty(next_id, next_ref.max(1));
        for (id, solid, refs) in bodies {
            let refs = match refs {
                Some(r) if r.faces.len() == self.kernel.face_count(&solid) && r.edges.len() == self.kernel.edge_count(&solid) => r,
                _ => self.new_refs(&solid),
            };
            let top = refs.faces.iter().chain(&refs.edges).max().map_or(0, |m| m + 1);
            self.state.next_ref = self.state.next_ref.max(top);
            self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
        }
        self.state.next_id = self.state.next_id.max(self.state.bodies.keys().max().map_or(1, |m| m + 1));
        self.clear_history();
        self.revision += 1;
    }

    fn replace_traced(&mut self, id: BodyId, t: Traced<K::Solid>) {
        let old = self.state.bodies[&id].refs.clone();
        let refs = self.traced_refs(&t.solid, &old, &t.history);
        self.state.bodies.insert(id, Rc::new(Body { solid: t.solid, refs }));
    }

    /// Compute a fillet or chamfer without changing the document.
    pub fn preview_blend(&self, body: BodyId, p: &BlendParams) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        Ok(blend(&self.kernel, solid, p)?.solid)
    }

    /// Run a fillet or chamfer and record it as one undoable step.
    pub fn commit_blend(&mut self, body: BodyId, p: &BlendParams) -> Result<BodyId, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = blend(&self.kernel, solid, p)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Move, turn or scale bodies about one pivot, as one undoable step. Their faces and edges keep
    /// their refs.
    pub fn commit_motion(&mut self, bodies: &[BodyId], m: &Motion) -> Result<(), KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select something to transform")) }
        if !(m.scale > 0.0) || !m.scale.is_finite() { return Err(KernelError::Invalid("the scale must be greater than zero")) }
        if m.is_identity() { return Err(KernelError::NoOp) }
        let mut moved = Vec::with_capacity(bodies.len());
        for id in bodies {
            let b = self.state.bodies.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            moved.push((*id, Body { solid: self.kernel.transform(&b.solid, m), refs: b.refs.clone() }));
        }
        self.checkpoint();
        for (id, b) in moved { self.state.bodies.insert(id, Rc::new(b)); }
        Ok(())
    }

    /// Plasticity's Scale along X, Y or Z: the bodies stretched about `pivot` by the matrix `m`
    /// (see [`Kernel::stretch`]) and then moved by `offset`, one undo step. A matrix that flattens
    /// a body is refused.
    pub fn commit_stretch(&mut self, bodies: &[BodyId], pivot: DVec3, m: glam::DMat3, offset: DVec3) -> Result<(), KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select something to scale")) }
        if !m.is_finite() || !(m.determinant().abs() > 1e-9) { return Err(KernelError::Invalid("the scale must be greater than zero along every axis")) }
        if !offset.is_finite() { return Err(KernelError::Invalid("the move is not a valid number")) }
        if m.abs_diff_eq(glam::DMat3::IDENTITY, 1e-12) && offset.length() < 1e-12 { return Err(KernelError::NoOp) }
        let mut moved = Vec::with_capacity(bodies.len());
        for id in bodies {
            let b = self.state.bodies.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let stretched = self.kernel.stretch(&b.solid, pivot, m)?;
            let solid = if offset.length() < 1e-12 { stretched } else { self.kernel.transform(&stretched, &Motion::translation(offset)) };
            moved.push((*id, Body { solid, refs: b.refs.clone() }));
        }
        self.checkpoint();
        for (id, b) in moved { self.state.bodies.insert(id, Rc::new(b)); }
        Ok(())
    }

    /// Delete bodies, as one undoable step.
    pub fn commit_delete(&mut self, bodies: &[BodyId]) -> Result<(), KernelError> { self.commit_delete_items(bodies, &[]) }

    /// Delete bodies and curves together, as one undoable step.
    pub fn commit_delete_items(&mut self, bodies: &[BodyId], curves: &[CurveId]) -> Result<(), KernelError> {
        if bodies.is_empty() && curves.is_empty() { return Err(KernelError::NoOp) }
        if bodies.iter().any(|id| !self.state.bodies.contains_key(id)) { return Err(KernelError::Invalid("that body no longer exists")) }
        if curves.iter().any(|id| !self.state.curves.contains_key(id)) { return Err(KernelError::Invalid("that curve no longer exists")) }
        self.checkpoint();
        for id in bodies { self.state.bodies.remove(id); }
        for id in curves { self.state.curves.remove(id); }
        Ok(())
    }

    pub fn curve_ids(&self) -> Vec<CurveId> { self.state.curves.keys().copied().collect() }
    pub fn curve(&self, id: CurveId) -> Option<&Curve> { self.state.curves.get(&id).map(|c| c.as_ref()) }
    pub fn next_curve(&self) -> CurveId { self.state.next_curve }

    /// Put back saved curves, e.g. after [`Document::replace_all`] when opening a file.
    pub fn replace_curves(&mut self, curves: impl IntoIterator<Item = (CurveId, Curve)>, next_curve: CurveId) {
        self.state.curves = curves.into_iter().map(|(id, c)| (id, Rc::new(c))).collect();
        self.state.next_curve = next_curve.max(self.state.curves.keys().max().map_or(1, |m| m + 1));
    }

    /// Add drawn curves, as one undoable step. Returns their ids, in order.
    pub fn commit_curves(&mut self, curves: Vec<Curve>) -> Result<Vec<CurveId>, KernelError> {
        if curves.is_empty() { return Err(KernelError::NoOp) }
        for c in &curves { c.check()?; }
        self.checkpoint();
        Ok(curves.into_iter().map(|c| {
            let id = self.state.next_curve;
            self.state.next_curve += 1;
            self.state.curves.insert(id, Rc::new(c));
            id
        }).collect())
    }

    /// Join Curves (J): the curves replaced by their joined runs, as one undoable step. Returns the
    /// new curves' ids.
    pub fn commit_join(&mut self, ids: &[CurveId]) -> Result<Vec<CurveId>, KernelError> {
        let curves = ids.iter().map(|id| self.curve(*id).cloned().ok_or(KernelError::Invalid("that curve no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        let joined = crate::join::join(&curves)?;
        for c in &joined { c.check()?; }
        self.checkpoint();
        for id in ids { self.state.curves.remove(id); }
        Ok(joined.into_iter().map(|c| {
            let id = self.state.next_curve;
            self.state.next_curve += 1;
            self.state.curves.insert(id, Rc::new(c));
            id
        }).collect())
    }

    /// Curve edits (Trim, Fillet Curve, Explode): the curves `ids` replaced by `curves`, as one
    /// undoable step. Returns the new curves' ids, in order.
    pub fn commit_replace_curves(&mut self, ids: &[CurveId], curves: Vec<Curve>) -> Result<Vec<CurveId>, KernelError> {
        if ids.is_empty() && curves.is_empty() { return Err(KernelError::NoOp) }
        if ids.iter().any(|id| !self.state.curves.contains_key(id)) { return Err(KernelError::Invalid("that curve no longer exists")) }
        for c in &curves { c.check()?; }
        self.checkpoint();
        for id in ids { self.state.curves.remove(id); }
        Ok(curves.into_iter().map(|c| {
            let id = self.state.next_curve;
            self.state.next_curve += 1;
            self.state.curves.insert(id, Rc::new(c));
            id
        }).collect())
    }

    /// The target as it would be after a boolean with each tool in turn.
    pub fn preview_boolean(&self, target: BodyId, tools: &[BodyId], op: BooleanOp) -> Result<Traced<K::Solid>, KernelError> {
        self.preview_boolean_as(target, tools, op, Materials::default())
    }

    /// A body taken as `m`; `None` when it takes part as it is.
    fn material(&self, id: BodyId, m: Material) -> Result<(Option<K::Solid>, bool), KernelError> {
        let s = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if m == Material::Default { return Ok((None, false)) }
        let (s, open) = self.kernel.with_material(s, m)?;
        Ok((Some(s), open))
    }

    /// A boolean with the target and tools taken as `mats` say (Boolean's Target and Tool Material).
    pub fn preview_boolean_as(&self, target: BodyId, tools: &[BodyId], op: BooleanOp, mats: Materials) -> Result<Traced<K::Solid>, KernelError> {
        if tools.is_empty() { return Err(KernelError::Invalid("select a tool body as well as the target")) }
        if tools.contains(&target) { return Err(KernelError::Invalid("the target can't also be a tool")) }
        let (taken, mut open) = self.material(target, mats.target)?;
        let mut cur: Option<Traced<K::Solid>> = None;
        for t in tools {
            let (tool_taken, tool_open) = self.material(*t, mats.tool)?;
            open = match op { BooleanOp::Union => open || tool_open, BooleanOp::Intersection => open && tool_open, BooleanOp::Difference => open };
            if open { return Err(KernelError::Invalid("that leaves a solid without end; change the target or tool material")) }
            let tool = match &tool_taken { Some(s) => s, None => self.get(*t).ok_or(KernelError::Invalid("that body no longer exists"))? };
            let base = match (&cur, &taken) {
                (Some(c), _) => &c.solid,
                (None, Some(s)) => s,
                (None, None) => self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))?,
            };
            let next = self.kernel.boolean(base, tool, op)?;
            cur = Some(match cur {
                // Chain the histories so the result's faces and edges trace back to the target.
                Some(prev) => Traced { solid: next.solid, history: chain(&prev.history, &next.history) },
                None => next,
            });
        }
        let t = cur.expect("at least one tool");
        if self.kernel.face_count(&t.solid) == 0 { return Err(KernelError::Invalid("the boolean leaves nothing")) }
        Ok(t)
    }

    /// Plasticity's Boolean: change the target by the tools and remove the tools unless kept, as
    /// one undoable step.
    pub fn commit_boolean(&mut self, target: BodyId, tools: &[BodyId], op: BooleanOp, keep_tools: bool) -> Result<BodyId, KernelError> {
        self.commit_boolean_as(target, tools, op, keep_tools, Materials::default())
    }

    /// Boolean with materials as one undoable step.
    pub fn commit_boolean_as(&mut self, target: BodyId, tools: &[BodyId], op: BooleanOp, keep_tools: bool, mats: Materials) -> Result<BodyId, KernelError> {
        let t = self.preview_boolean_as(target, tools, op, mats)?;
        self.checkpoint();
        self.replace_traced(target, t);
        if !keep_tools { for id in tools { self.state.bodies.remove(id); } }
        Ok(target)
    }

    /// Boolean's Shift+Q slice: the target with the tools cut away, and for each tool the piece of
    /// the target inside it.
    pub fn preview_boolean_slice(&self, target: BodyId, tools: &[BodyId]) -> Result<(Traced<K::Solid>, Vec<K::Solid>), KernelError> {
        self.preview_boolean_slice_as(target, tools, Materials::default())
    }

    /// Slice with materials.
    pub fn preview_boolean_slice_as(&self, target: BodyId, tools: &[BodyId], mats: Materials) -> Result<(Traced<K::Solid>, Vec<K::Solid>), KernelError> {
        let rest = self.preview_boolean_as(target, tools, BooleanOp::Difference, mats)?;
        let (taken, _) = self.material(target, mats.target)?;
        let body = match &taken { Some(s) => s, None => self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))? };
        let pieces = tools.iter().map(|t| {
            let (tool_taken, _) = self.material(*t, mats.tool)?;
            let tool = match &tool_taken { Some(s) => s, None => self.get(*t).ok_or(KernelError::Invalid("that body no longer exists"))? };
            let piece = self.kernel.boolean(body, tool, BooleanOp::Intersection)?.solid;
            if self.kernel.face_count(&piece) == 0 { return Err(KernelError::Invalid("a tool does not meet the body")) }
            Ok(piece)
        }).collect::<Result<Vec<_>, KernelError>>()?;
        Ok((rest, pieces))
    }

    /// Run a slice as one undoable step: the target keeps its id and the pieces become new bodies,
    /// returned in tool order. The tools go unless kept.
    pub fn commit_boolean_slice(&mut self, target: BodyId, tools: &[BodyId], keep_tools: bool) -> Result<Vec<BodyId>, KernelError> {
        self.commit_boolean_slice_as(target, tools, keep_tools, Materials::default())
    }

    /// Slice with materials as one undoable step.
    pub fn commit_boolean_slice_as(&mut self, target: BodyId, tools: &[BodyId], keep_tools: bool, mats: Materials) -> Result<Vec<BodyId>, KernelError> {
        let (rest, pieces) = self.preview_boolean_slice_as(target, tools, mats)?;
        self.checkpoint();
        self.replace_traced(target, rest);
        if !keep_tools { for id in tools { self.state.bodies.remove(id); } }
        Ok(pieces.into_iter().map(|solid| self.add_unrecorded(solid)).collect())
    }

    /// Boolean Region, without changing the document: a solid for each part of space the target
    /// and tools close off, largest first.
    pub fn preview_boolean_region(&self, target: BodyId, tools: &[BodyId]) -> Result<Vec<K::Solid>, KernelError> {
        if tools.contains(&target) { return Err(KernelError::Invalid("the target can't also be a tool")) }
        let bodies = std::iter::once(&target).chain(tools).map(|id| self.get(*id).ok_or(KernelError::Invalid("that body no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        let mut out = self.kernel.regions(&bodies)?;
        let size = |s: &K::Solid| self.kernel.tessellate(s, 0.1).map(|t| t.volume()).unwrap_or(0.0);
        let mut sized: Vec<(f64, K::Solid)> = out.drain(..).map(|s| (size(&s), s)).collect();
        sized.sort_by(|a, b| b.0.total_cmp(&a.0));
        Ok(sized.into_iter().map(|(_, s)| s).collect())
    }

    /// Boolean Region as one undoable step: the target becomes the largest region, the others new
    /// bodies (returned), and the tools go unless kept.
    pub fn commit_boolean_region(&mut self, target: BodyId, tools: &[BodyId], keep_tools: bool) -> Result<Vec<BodyId>, KernelError> {
        let mut regions = self.preview_boolean_region(target, tools)?;
        let first = regions.remove(0);
        self.checkpoint();
        let refs = self.new_refs(&first);
        self.state.bodies.insert(target, Rc::new(Body { solid: first, refs }));
        if !keep_tools { for id in tools { self.state.bodies.remove(id); } }
        Ok(regions.into_iter().map(|solid| self.add_unrecorded(solid)).collect())
    }

    /// Add `solid` as a body within the last undo step (Plasticity's T keep tools: the extruded
    /// shape kept beside the boolean it took part in).
    pub fn keep_in_last_step(&mut self, solid: K::Solid) -> BodyId { self.add_unrecorded(solid) }

    /// Bodies and curves from another file put into this document (File menu, Recent Files: "Files
    /// can be dragged into the current session"), as one undoable step. They get new ids, in order.
    pub fn commit_appended(&mut self, solids: Vec<K::Solid>, curves: Vec<Curve>) -> Result<(Vec<BodyId>, Vec<CurveId>), KernelError> {
        if solids.is_empty() && curves.is_empty() { return Err(KernelError::NoOp) }
        for c in &curves { c.check()?; }
        self.checkpoint();
        let bodies = solids.into_iter().map(|s| self.add_unrecorded(s)).collect();
        let curves = curves.into_iter().map(|c| {
            let id = self.state.next_curve;
            self.state.next_curve += 1;
            self.state.curves.insert(id, Rc::new(c));
            id
        }).collect();
        Ok((bodies, curves))
    }

    fn add_unrecorded(&mut self, solid: K::Solid) -> BodyId {
        let id = self.state.next_id;
        self.state.next_id += 1;
        let refs = self.new_refs(&solid);
        self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
        id
    }

    /// Copy bodies in place, as one undoable step. Returns the new ids, in order. The copies get
    /// their own refs.
    pub fn commit_duplicate(&mut self, bodies: &[BodyId]) -> Result<Vec<BodyId>, KernelError> {
        if bodies.is_empty() { return Err(KernelError::NoOp) }
        let copies = bodies.iter().map(|id| {
            let b = self.state.bodies.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            Ok(self.kernel.transform(&b.solid, &Motion::translation(DVec3::ZERO)))
        }).collect::<Result<Vec<_>, KernelError>>()?;
        self.checkpoint();
        Ok(copies.into_iter().map(|solid| {
            let id = self.state.next_id;
            self.state.next_id += 1;
            let refs = self.new_refs(&solid);
            self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
            id
        }).collect())
    }

    /// Compute an extrude without changing the document: what a live preview shows.
    pub fn preview_extrude(&self, target: Option<BodyId>, p: &ExtrudeParams) -> Result<ExtrudeResult<K::Solid>, KernelError> {
        extrude(&self.kernel, target.and_then(|id| self.get(id)), p)
    }

    /// Plasticity's Extrude with several targets: `target` and the bodies in `more`. A union (or an
    /// extrude pulled out) joins them all into the first, the others folded in and gone, as
    /// Plasticity's union folds extra targets in as tools; a cut, intersect or slice works on each
    /// target the shape reaches, and leaves the ones it misses. Without a document change.
    pub fn preview_extrude_many(&self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams) -> Result<ExtrudeMany<K::Solid>, KernelError> {
        if p.distance.abs() < 1e-9 && p.back.abs() < 1e-9 { return Err(KernelError::NoOp) }
        let tool = crate::extrude::tool(&self.kernel, target.and_then(|id| self.get(id)), p)?;
        self.extrude_many_with(target, more, p, tool)
    }

    /// Plasticity's regions of drawn curves taken together (see `Kernel::curve_regions`), on the
    /// first curve's plane; every curve must lie on it.
    pub fn curve_regions(&self, curves: &[CurveId]) -> Result<Vec<K::Solid>, KernelError> {
        let first = self.curve(*curves.first().ok_or(KernelError::Invalid("select the curves first"))?).ok_or(KernelError::Invalid("that curve no longer exists"))?;
        let f = first.frame();
        let paths = curves.iter().map(|id| self.curve(*id).map(|c| c.path()).ok_or(KernelError::Invalid("that curve no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        self.kernel.curve_regions(&paths, f.origin, f.normal)
    }

    /// The extrude's shape from the `pieces` of the regions of `curves` (Plasticity's regions of
    /// crossing, touching or nested curves), each drawn out as `p` says.
    pub fn region_pieces_tool(&self, curves: &[CurveId], pieces: &[u32], p: &ExtrudeParams) -> Result<K::Solid, KernelError> {
        let sheets = self.curve_regions(curves)?;
        if pieces.is_empty() { return Err(KernelError::Invalid("select a region first")) }
        let one = ExtrudeParams { face: Some(0), more_faces: vec![], individual: false, more_regions: vec![], ..p.clone() };
        let mut out: Option<K::Solid> = None;
        for &n in pieces {
            let sheet = sheets.get(n as usize).ok_or(KernelError::Invalid("that region no longer exists"))?;
            let t = crate::extrude::tool(&self.kernel, Some(sheet), &one)?;
            out = Some(match out { None => t, Some(all) => self.kernel.boolean(&all, &t, BooleanOp::Union)?.solid });
        }
        Ok(out.expect("at least one piece"))
    }

    /// Extrude of region pieces onto the targets, without a document change.
    pub fn preview_extrude_pieces(&self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams, curves: &[CurveId], pieces: &[u32]) -> Result<ExtrudeMany<K::Solid>, KernelError> {
        if p.distance.abs() < 1e-9 && p.back.abs() < 1e-9 { return Err(KernelError::NoOp) }
        let tool = self.region_pieces_tool(curves, pieces, p)?;
        self.extrude_many_with(target, more, p, tool)
    }

    /// Extrude of region pieces as one undoable step.
    pub fn commit_extrude_pieces(&mut self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams, curves: &[CurveId], pieces: &[u32]) -> Result<BodyId, KernelError> {
        let r = self.preview_extrude_pieces(target, more, p, curves, pieces)?;
        self.checkpoint();
        self.apply_many(r)
    }

    fn extrude_many_with(&self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams, tool: K::Solid) -> Result<ExtrudeMany<K::Solid>, KernelError> {
        let copy = |t: &K::Solid| self.kernel.transform(t, &Motion::translation(DVec3::ZERO));
        let t0 = target.and_then(|id| self.get(id));
        let first = crate::extrude::combine(&self.kernel, t0, copy(&tool), p.operation, crate::extrude::outward(&self.kernel, t0, p), crate::extrude::MISSES[0]);
        let single = |r: ExtrudeResult<K::Solid>| match r {
            ExtrudeResult::New(s) => ExtrudeMany { changed: vec![], new: Some(s), folded: vec![] },
            r => ExtrudeMany { changed: vec![(target.expect("a change has a target"), r)], new: None, folded: vec![] },
        };
        let mut rest: Vec<BodyId> = vec![];
        for id in more { if Some(*id) != target && !rest.contains(id) { rest.push(*id) } }
        let Some(tid) = target else { return Ok(single(first?)) };
        if rest.is_empty() || p.operation == Operation::NewBody { return Ok(single(first?)) }
        let body = |id: BodyId| self.get(id).ok_or(KernelError::Invalid("that body no longer exists"));
        let k = &self.kernel;
        let unite = match p.operation { Operation::Union => true, Operation::Auto => crate::extrude::outward(k, Some(body(tid)?), p), _ => false };
        if unite {
            let mut out = single(first?);
            for id in rest {
                let b = body(id)?;
                if let Some(s) = out.new.take() {
                    out.new = Some(k.boolean(&s, b, BooleanOp::Union)?.solid);
                } else if let Some((_, ExtrudeResult::Replace { solid, history, .. })) = out.changed.first_mut() {
                    let t = k.boolean(solid, b, BooleanOp::Union)?;
                    *history = chain(history, &t.history);
                    *solid = t.solid;
                }
                out.folded.push(id);
            }
            return Ok(out);
        }
        let op = match p.operation { Operation::Intersect => Operation::Intersect, Operation::Slice => Operation::Slice, _ => Operation::Difference };
        let mut changed = vec![];
        for id in std::iter::once(tid).chain(rest) {
            let copy = k.transform(&tool, &Motion::translation(DVec3::ZERO));
            match crate::extrude::combine(k, Some(body(id)?), copy, op, false, crate::extrude::MISSES[0]) {
                Ok(ExtrudeResult::New(_)) => {}
                Ok(r) => changed.push((id, r)),
                Err(KernelError::Invalid(m)) if crate::extrude::MISSES.contains(&m) => {}
                Err(e) => return Err(e),
            }
        }
        if changed.is_empty() { return Ok(single(first?)) }
        Ok(ExtrudeMany { changed, new: None, folded: vec![] })
    }

    /// Extrude onto several targets as one undoable step. Returns the first body changed or made.
    pub fn commit_extrude_many(&mut self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams) -> Result<BodyId, KernelError> {
        let r = self.preview_extrude_many(target, more, p)?;
        self.checkpoint();
        self.apply_many(r)
    }

    /// Plasticity's Extrude of a mixed selection: the region or faces as `p` says, onto its targets,
    /// and the `curves` drawn out along `direction` into sheets of their own, as one undoable step.
    pub fn commit_extrude_mixed(&mut self, target: Option<BodyId>, more: &[BodyId], p: &ExtrudeParams, curves: &[CurveId], direction: DVec3) -> Result<BodyId, KernelError> {
        let r = self.preview_extrude_many(target, more, p)?;
        let sheets = self.preview_extrude_curves(curves, direction, p.distance, p.back)?;
        self.checkpoint();
        let id = self.apply_many(r)?;
        for s in sheets { self.add_unrecorded(s); }
        Ok(id)
    }

    fn apply_many(&mut self, r: ExtrudeMany<K::Solid>) -> Result<BodyId, KernelError> {
        let mut first = None;
        for (id, x) in r.changed {
            match x {
                ExtrudeResult::Replace { solid, history, .. } => self.replace_traced(id, Traced { solid, history }),
                ExtrudeResult::Slice { solid, history, piece } => { self.replace_traced(id, Traced { solid, history }); self.add_unrecorded(piece); }
                ExtrudeResult::New(_) => {}
            }
            first.get_or_insert(id);
        }
        if let Some(s) = r.new { let id = self.add_unrecorded(s); first.get_or_insert(id); }
        for id in r.folded { self.state.bodies.remove(&id); }
        first.ok_or(KernelError::NoOp)
    }

    /// Plasticity's Extrude of curves: each curve drawn out `distance` along `direction` (and `back`
    /// the other way) into a sheet of its own, without changing the document.
    pub fn preview_extrude_curves(&self, curves: &[CurveId], direction: DVec3, distance: f64, back: f64) -> Result<Vec<K::Solid>, KernelError> {
        if curves.is_empty() { return Err(KernelError::Invalid("select a curve first")) }
        if !direction.is_finite() || direction.length() < 1e-9 { return Err(KernelError::Invalid("the extrude direction is not valid")) }
        if !distance.is_finite() || !back.is_finite() { return Err(KernelError::Invalid("the distance is not a valid number")) }
        let d = direction.normalize();
        let (from, to) = if distance >= 0.0 { (-back.abs(), distance) } else { (distance, back.abs()) };
        if to - from < 1e-9 { return Err(KernelError::NoOp) }
        curves.iter().map(|id| {
            let c = self.curve(*id).ok_or(KernelError::Invalid("that curve no longer exists"))?;
            self.kernel.extrude_curve(&c.path(), d * from, d * (to - from))
        }).collect()
    }

    /// Extrude curves into sheets, one body each, as one undoable step. Returns the new ids.
    pub fn commit_extrude_curves(&mut self, curves: &[CurveId], direction: DVec3, distance: f64, back: f64) -> Result<Vec<BodyId>, KernelError> {
        let sheets = self.preview_extrude_curves(curves, direction, distance, back)?;
        self.checkpoint();
        Ok(sheets.into_iter().map(|solid| {
            let id = self.state.next_id;
            self.state.next_id += 1;
            let refs = self.new_refs(&solid);
            self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
            id
        }).collect())
    }

    /// Run an extrude and record it as one undoable step. Returns the body it created or changed.
    pub fn commit_extrude(&mut self, target: Option<BodyId>, p: &ExtrudeParams) -> Result<BodyId, KernelError> {
        let r = self.preview_extrude(target, p)?;
        Ok(self.commit_result(target, r))
    }

    fn commit_result(&mut self, target: Option<BodyId>, r: ExtrudeResult<K::Solid>) -> BodyId {
        match r {
            ExtrudeResult::New(solid) => self.add(solid),
            ExtrudeResult::Replace { solid, history, .. } => {
                let id = target.expect("a replace always has a target");
                self.checkpoint();
                self.replace_traced(id, Traced { solid, history });
                id
            }
            ExtrudeResult::Slice { solid, history, piece } => {
                let id = target.expect("a slice always has a target");
                self.checkpoint();
                self.replace_traced(id, Traced { solid, history });
                self.add_unrecorded(piece);
                id
            }
        }
    }

    /// The region inside a closed curve, as a profile on its plane.
    fn region(&self, curve: CurveId) -> Result<(Profile, Frame), KernelError> {
        let c = self.curve(curve).ok_or(KernelError::Invalid("that curve no longer exists"))?;
        let profile = c.profile().ok_or(KernelError::Invalid("only a closed curve has a region"))?;
        Ok((profile, c.frame()))
    }

    /// The guides' curves: drawn ones looked up, given ones as they are.
    fn guide_paths(&self, guides: &[GuideRef]) -> Result<Vec<Path>, KernelError> {
        guides.iter().map(|g| match g {
            GuideRef::Drawn(id) => self.curve(*id).map(|c| c.path()).ok_or(KernelError::Invalid("that guide no longer exists")),
            GuideRef::Shape(c) => Ok(c.path()),
        }).collect()
    }

    /// Revolve, Loft or Sweep of drawn regions. Loft takes them in order; the others take one.
    pub fn form_params(&self, regions: &[CurveId], kind: FormRequest, operation: Operation) -> Result<FormParams, KernelError> {
        let (first, rest) = regions.split_first().ok_or(KernelError::Invalid("select a region first"))?;
        let c = self.curve(*first).ok_or(KernelError::Invalid("that curve no longer exists"))?;
        self.form_params_of(c, regions, rest, kind, operation)
    }

    /// Revolve or Sweep of a profile given whole (a face's outline: Plasticity sweeps faces too).
    pub fn form_params_given(&self, profile: &Curve, kind: FormRequest, operation: Operation) -> Result<FormParams, KernelError> {
        self.form_params_of(profile, &[], &[], kind, operation)
    }

    /// The form of profile `c`; `regions` are the drawn profiles' ids (none for a given one), `rest` a loft's others.
    fn form_params_of(&self, c: &Curve, regions: &[CurveId], rest: &[CurveId], kind: FormRequest, operation: Operation) -> Result<FormParams, KernelError> {
        // An open curve revolves or sweeps into a sheet (manual: a curve makes a sheet).
        if c.profile().is_none() {
            let curve = c.path();
            let frame = c.frame();
            let kind = match kind {
                FormRequest::Revolve { axis_point, axis_dir, angle, .. } => FormKind::RevolveCurve { curve, axis_point, axis_dir, angle },
                FormRequest::Sweep { path, twist, scale } => {
                    if regions.first() == Some(&path) { return Err(KernelError::Invalid("pick a path other than the profile")) }
                    if twist.abs() > 1e-12 || (scale - 1.0).abs() > 1e-12 { return Err(KernelError::Invalid("twist and scale take a region; set them back to 0 and 1")) }
                    let path = self.curve(path).ok_or(KernelError::Invalid("that path no longer exists"))?.path();
                    FormKind::SweepCurve { curve, path }
                }
                _ => return Err(KernelError::Invalid("only a closed curve has a region")),
            };
            return Ok(FormParams { profile: Profile::Polygon(vec![]), frame, kind, operation });
        }
        let (profile, frame) = (c.profile().ok_or(KernelError::Invalid("only a closed curve has a region"))?, c.frame());
        let kind = match kind {
            FormRequest::Revolve { axis_point, axis_dir, angle, thickness } => FormKind::Revolve { axis_point, axis_dir, angle, thickness },
            FormRequest::Loft => FormKind::Loft { more: rest.iter().map(|&id| self.region(id)).collect::<Result<_, _>>()?, guides: vec![] },
            FormRequest::LoftGuided { guides } => {
                if guides.iter().any(|g| matches!(g, GuideRef::Drawn(id) if regions.contains(id))) { return Err(KernelError::Invalid("a curve can't be both a profile and a guide")) }
                let guides = self.guide_paths(&guides)?;
                FormKind::Loft { more: rest.iter().map(|&id| self.region(id)).collect::<Result<_, _>>()?, guides }
            }
            FormRequest::Sweep { path, twist, scale } => {
                if regions.contains(&path) { return Err(KernelError::Invalid("pick a path other than the profile")) }
                let path = self.curve(path).ok_or(KernelError::Invalid("that path no longer exists"))?.path();
                FormKind::Sweep { path, twist, scale, guides: vec![], method: Default::default(), align: Default::default(), round: false }
            }
            FormRequest::SweepGuided { path, guides, method, align, round } => {
                if regions.contains(&path) { return Err(KernelError::Invalid("pick a path other than the profile")) }
                if guides.iter().any(|g| matches!(g, GuideRef::Drawn(id) if *id == path || regions.contains(id))) { return Err(KernelError::Invalid("pick a guide other than the path and the profile")) }
                let path = self.curve(path).ok_or(KernelError::Invalid("that path no longer exists"))?.path();
                let guides = self.guide_paths(&guides)?;
                FormKind::Sweep { path, twist: 0.0, scale: 1.0, guides, method, align, round }
            }
            FormRequest::Subd { cage, options } => FormKind::Subd { cage, options },
        };
        Ok(FormParams { profile, frame, kind, operation })
    }

    pub fn preview_form(&self, target: Option<BodyId>, p: &FormParams) -> Result<ExtrudeResult<K::Solid>, KernelError> {
        form(&self.kernel, target.and_then(|id| self.get(id)), p)
    }

    /// Run a Revolve, Loft or Sweep as one undoable step. Returns the body it created or changed.
    pub fn commit_form(&mut self, target: Option<BodyId>, p: &FormParams) -> Result<BodyId, KernelError> {
        let r = self.preview_form(target, p)?;
        Ok(self.commit_result(target, r))
    }

    /// Revolve or Sweep of several regions at once (Plasticity takes every selected region): each
    /// region's shape, fused into one, then joined, cut or intersected with the target together.
    pub fn preview_forms(&self, target: Option<BodyId>, ps: &[FormParams]) -> Result<ExtrudeResult<K::Solid>, KernelError> {
        match ps {
            [] => Err(KernelError::Invalid("select a region first")),
            [p] => self.preview_form(target, p),
            _ => {
                let tool = self.forms_tool(ps)?;
                crate::extrude::combine(&self.kernel, target.and_then(|id| self.get(id)), tool, ps[0].operation, true, "the shape does not meet the body")
            }
        }
    }

    /// The shapes of several forms fused into one tool.
    pub fn forms_tool(&self, ps: &[FormParams]) -> Result<K::Solid, KernelError> {
        let (first, rest) = ps.split_first().ok_or(KernelError::Invalid("select a region first"))?;
        let mut tool = crate::form::tool(&self.kernel, first)?;
        for p in rest {
            let next = crate::form::tool(&self.kernel, p)?;
            tool = self.kernel.boolean(&tool, &next, BooleanOp::Union)?.solid;
        }
        if !self.kernel.is_valid(&tool) || self.kernel.solid_count(&tool) == 0 {
            return Err(KernelError::Invalid("the shape crosses itself; change the axis, path or profiles"));
        }
        Ok(tool)
    }

    /// Commit several forms as one undoable step (see preview_forms), keeping the tool with `keep`.
    pub fn commit_forms_keeping(&mut self, target: Option<BodyId>, ps: &[FormParams], keep: bool) -> Result<BodyId, KernelError> {
        if let [p] = ps { return self.commit_form_keeping(target, p, keep) }
        let r = self.preview_forms(target, ps)?;
        let tool = if keep && !matches!(r, ExtrudeResult::New(_)) { Some(self.forms_tool(ps)?) } else { None };
        let id = self.commit_result(target, r);
        if let Some(t) = tool { self.add_unrecorded(t); }
        Ok(id)
    }

    /// A live Loft or Sweep made again from its curves: the body `id` replaced by the new shape,
    /// keeping its id, in one undo step.
    pub fn commit_forms_replacing(&mut self, id: BodyId, ps: &[FormParams]) -> Result<BodyId, KernelError> {
        if !self.state.bodies.contains_key(&id) { return Err(KernelError::Invalid("that body no longer exists")) }
        let shape = self.forms_tool(ps)?;
        self.checkpoint();
        let refs = self.new_refs(&shape);
        self.state.bodies.insert(id, Rc::new(Body { solid: shape, refs }));
        Ok(id)
    }

    /// Commit a form; with `keep` a union, difference, intersect or slice also keeps the new shape
    /// as a body of its own (Plasticity's T keep tools), in the same undo step.
    pub fn commit_form_keeping(&mut self, target: Option<BodyId>, p: &FormParams, keep: bool) -> Result<BodyId, KernelError> {
        let r = self.preview_form(target, p)?;
        let made = keep && !matches!(r, ExtrudeResult::New(_));
        let tool = if made { Some(crate::form::tool(&self.kernel, p)?) } else { None };
        let id = self.commit_result(target, r);
        if let Some(t) = tool { self.add_unrecorded(t); }
        Ok(id)
    }

    /// Revolve or Sweep of a body's face as it is, curved or flat, its holes with it (Plasticity
    /// revolves and sweeps faces): the new solid on its own.
    pub fn face_form_tool(&self, body: BodyId, face: u32, how: &FaceForm) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let tool = match how {
            FaceForm::Revolve { axis_point, axis_dir, angle } => self.kernel.revolve_face(solid, face, *axis_point, *axis_dir, *angle)?,
            FaceForm::Sweep { path } => self.kernel.sweep_face(solid, face, path)?,
        };
        if !self.kernel.is_valid(&tool) || self.kernel.solid_count(&tool) == 0 {
            return Err(KernelError::Invalid("the shape crosses itself; change the axis or path"));
        }
        Ok(tool)
    }

    /// The face form joined, cut or intersected with `target` (or a new body).
    pub fn preview_face_form(&self, target: Option<BodyId>, body: BodyId, face: u32, how: &FaceForm, operation: Operation) -> Result<ExtrudeResult<K::Solid>, KernelError> {
        let tool = self.face_form_tool(body, face, how)?;
        crate::extrude::combine(&self.kernel, target.and_then(|id| self.get(id)), tool, operation, true, "the shape does not meet the body")
    }

    /// Commit a face form as one undo step; with `keep` the new shape stays as a body of its own too.
    pub fn commit_face_form_keeping(&mut self, target: Option<BodyId>, body: BodyId, face: u32, how: &FaceForm, operation: Operation, keep: bool) -> Result<BodyId, KernelError> {
        let r = self.preview_face_form(target, body, face, how, operation)?;
        let tool = if keep && !matches!(r, ExtrudeResult::New(_)) { Some(self.face_form_tool(body, face, how)?) } else { None };
        let id = self.commit_result(target, r);
        if let Some(t) = tool { self.add_unrecorded(t); }
        Ok(id)
    }

    /// Compute an Offset Face without changing the document.
    pub fn preview_offset(&self, body: BodyId, faces: &[u32], distance: f64, angle: f64, grow: Grow) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        Ok(offset_faces_grow(&self.kernel, solid, faces, distance, angle, grow)?.solid)
    }

    /// Run an Offset Face as one undoable step; faces and edges keep their refs.
    pub fn commit_offset(&mut self, body: BodyId, faces: &[u32], distance: f64, angle: f64, grow: Grow) -> Result<BodyId, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = offset_faces_grow(&self.kernel, solid, faces, distance, angle, grow)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Plasticity's Move Face (G or R with faces selected), without changing the document: `faces`
    /// of `body` moved and turned by `motion`, the faces around them following.
    pub fn preview_move_faces(&self, body: BodyId, faces: &[u32], motion: &Motion) -> Result<Traced<K::Solid>, KernelError> {
        self.preview_move_faces_grow(body, faces, motion, Grow::Moving)
    }

    /// Move Face with Plasticity's Grow [T 24:39] (as Offset Face's): flat faces moved straight out
    /// across themselves, all by the same distance, past the body's outer wall take the wall with
    /// them (Moving), stop at it (Fixed) or carry on by themselves (None). Any other move, or one
    /// short of the wall, is the same in all three.
    pub fn preview_move_faces_grow(&self, body: BodyId, faces: &[u32], motion: &Motion, grow: Grow) -> Result<Traced<K::Solid>, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to move")) }
        if (motion.scale - 1.0).abs() > 1e-12 { return Err(KernelError::Invalid("faces move and turn; scale the whole body instead")) }
        if motion.is_identity() { return Err(KernelError::NoOp) }
        if motion.angle.abs() < 1e-12 {
            let len = motion.offset.length();
            let across: Option<Vec<f64>> = faces.iter().map(|&f| {
                let n = self.kernel.face_normal(solid, f)?;
                (n.cross(motion.offset).length() <= 1e-9 * len.max(1.0)).then(|| n.dot(motion.offset))
            }).collect();
            if let Some(d) = across.filter(|d| d.iter().all(|&x| (x - d[0]).abs() < 1e-9) && d[0] > 1e-9) {
                let mut sorted = faces.to_vec();
                sorted.sort_unstable();
                sorted.dedup();
                if let Some(t) = crate::form::grown_past_wall(&self.kernel, solid, &sorted, d[0], 0.0, grow)? {
                    if self.kernel.is_valid(&t.solid) && self.kernel.solid_count(&t.solid) == self.kernel.solid_count(solid) { return Ok(t) }
                }
            }
        }
        let t = self.kernel.move_faces(solid, faces, motion)?;
        if !self.kernel.is_valid(&t.solid) || self.kernel.solid_count(&t.solid) != self.kernel.solid_count(solid) {
            return Err(KernelError::Invalid("moving the faces that far breaks the body; try a smaller move"));
        }
        Ok(t)
    }

    /// Move Face with Plasticity's Step set to Prefer Step (inferred: [T 24:39] shows only the
    /// choice): the faces' neighbours stay where they are and new walls join each face's old
    /// outline to where it went, so each face is swept along the move and the sweep added where
    /// the face goes out, cut away where it goes in. A move along the face's own plane gives no
    /// step; turns go the Prefer Grow way.
    pub fn preview_move_faces_step(&self, body: BodyId, faces: &[u32], motion: &Motion) -> Result<Traced<K::Solid>, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to move")) }
        if motion.angle.abs() > 1e-12 || (motion.scale - 1.0).abs() > 1e-12 { return self.preview_move_faces(body, faces, motion) }
        let len = motion.offset.length();
        if len < 1e-9 { return Err(KernelError::NoOp) }
        let dir = motion.offset / len;
        let mut sweeps = Vec::new();
        for &f in faces {
            let n = self.kernel.face_normal(solid, f).ok_or(KernelError::Invalid("that face no longer exists"))?;
            let across = n.dot(dir);
            if across.abs() < 1e-6 { continue }
            let sweep = self.kernel.extrude_face_along(solid, f, dir, &Extent { distance: len, back: 0.0, angle: 0.0, thickness: 0.0, outer: 0.0 })?;
            sweeps.push((sweep, if across > 0.0 { BooleanOp::Union } else { BooleanOp::Difference }));
        }
        if sweeps.is_empty() { return Err(KernelError::Invalid("a face moved along itself makes no step; move it off its plane")) }
        let mut out: Option<Traced<K::Solid>> = None;
        for (sweep, op) in &sweeps {
            let t = self.kernel.boolean(out.as_ref().map_or(solid, |t| &t.solid), sweep, *op)?;
            out = Some(match out { None => t, Some(was) => Traced { history: chain(&was.history, &t.history), solid: t.solid } });
        }
        let t = out.unwrap();
        if !self.kernel.is_valid(&t.solid) || self.kernel.solid_count(&t.solid) != self.kernel.solid_count(solid) {
            return Err(KernelError::Invalid("that step breaks the body; try a smaller move"));
        }
        Ok(t)
    }

    /// Move Face with Prefer Step as one undoable step.
    pub fn commit_move_faces_step(&mut self, body: BodyId, faces: &[u32], motion: &Motion) -> Result<BodyId, KernelError> {
        let t = self.preview_move_faces_step(body, faces, motion)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Move Face as one undoable step; faces and edges keep their refs.
    pub fn commit_move_faces(&mut self, body: BodyId, faces: &[u32], motion: &Motion) -> Result<BodyId, KernelError> {
        self.commit_move_faces_grow(body, faces, motion, Grow::Moving)
    }

    /// Move Face with a Grow mode as one undoable step.
    pub fn commit_move_faces_grow(&mut self, body: BodyId, faces: &[u32], motion: &Motion, grow: Grow) -> Result<BodyId, KernelError> {
        let t = self.preview_move_faces_grow(body, faces, motion, grow)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// G or R with edges of a solid selected, without changing the document: `edges` of `body` and
    /// their corners moved and turned by `motion`, the flat faces beside them tilting to follow.
    pub fn preview_move_edges(&self, body: BodyId, edges: &[u32], motion: &Motion) -> Result<Traced<K::Solid>, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if edges.is_empty() { return Err(KernelError::Invalid("select the edges to move")) }
        if (motion.scale - 1.0).abs() > 1e-12 { return Err(KernelError::Invalid("edges move and turn; scale the whole body instead")) }
        if motion.is_identity() { return Err(KernelError::NoOp) }
        let t = self.kernel.move_edges(solid, edges, motion)?;
        if !self.kernel.is_valid(&t.solid) || self.kernel.solid_count(&t.solid) != self.kernel.solid_count(solid) {
            return Err(KernelError::Invalid("moving the edges that far breaks the body; try a smaller move"));
        }
        Ok(t)
    }

    /// Move Edge as one undoable step; faces and edges keep their refs.
    pub fn commit_move_edges(&mut self, body: BodyId, edges: &[u32], motion: &Motion) -> Result<BodyId, KernelError> {
        let t = self.preview_move_edges(body, edges, motion)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Box, Cylinder or Sphere, as a new body or combined with `target` by `operation` (Plasticity's
    /// Q, W, Shift+E, Shift+Q and B while sizing a primitive), without changing the document.
    pub fn preview_primitive(&self, p: &Primitive, target: Option<BodyId>, operation: Operation) -> Result<ExtrudeResult<K::Solid>, KernelError> {
        let solid = crate::solids::primitive(&self.kernel, p)?;
        let body = target.map(|id| self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))).transpose()?;
        let operation = if operation == Operation::Auto { Operation::NewBody } else { operation };
        crate::extrude::combine(&self.kernel, body, solid, operation, true, "the solid does not meet the body")
    }

    /// Run a primitive as one undoable step. Returns the body it created or changed.
    pub fn commit_primitive(&mut self, p: &Primitive, target: Option<BodyId>, operation: Operation) -> Result<BodyId, KernelError> {
        let r = self.preview_primitive(p, target, operation)?;
        Ok(self.commit_result(target, r))
    }

    /// A primitive combined with `target` that also stays as a body of its own (Plasticity's T, keep
    /// tools), as one undoable step. Returns the changed target and the kept primitive.
    pub fn commit_primitive_keeping(&mut self, p: &Primitive, target: BodyId, operation: Operation) -> Result<(BodyId, BodyId), KernelError> {
        if matches!(operation, Operation::NewBody | Operation::Auto) { return Err(KernelError::Invalid("only a union, difference, intersect or slice keeps the primitive")) }
        let tool = crate::solids::primitive(&self.kernel, p)?;
        let r = self.preview_primitive(p, Some(target), operation)?;
        let id = self.commit_result(Some(target), r);
        Ok((id, self.add_unrecorded(tool)))
    }

    /// Compute a Shell without changing the document.
    pub fn preview_shell(&self, body: BodyId, faces: &[u32], thickness: f64) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        Ok(crate::solids::shell(&self.kernel, solid, faces, thickness)?.solid)
    }

    /// Run a Shell as one undoable step; the outer faces and edges keep their refs.
    pub fn commit_shell(&mut self, body: BodyId, faces: &[u32], thickness: f64) -> Result<BodyId, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = crate::solids::shell(&self.kernel, solid, faces, thickness)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Plasticity's Delete Redundant Topology on the bodies, as one undoable step: faces that share a
    /// surface merge, and edges that share a curve. Returns how many faces and edges went.
    /// Plasticity's Reverse Sheet: the sheets' faces turned to face the other way, as one undoable
    /// step. Faces and edges keep their numbers and refs.
    pub fn commit_reverse_sheets(&mut self, bodies: &[BodyId]) -> Result<(), KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select the sheets to reverse")) }
        let mut done = Vec::with_capacity(bodies.len());
        for id in bodies {
            let b = self.state.bodies.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            if !self.kernel.is_sheet(&b.solid) { return Err(KernelError::Invalid("Reverse Sheet works on sheets; a solid always faces out")) }
            done.push((*id, Body { solid: self.kernel.reversed(&b.solid)?, refs: b.refs.clone() }));
        }
        self.checkpoint();
        for (id, b) in done { self.state.bodies.insert(id, Rc::new(b)); }
        Ok(())
    }

    /// Plasticity's Find Boundary Edges: each body's edges that bound only one face (its open sides).
    pub fn boundary_edges(&self, bodies: &[BodyId]) -> Result<Vec<(BodyId, Vec<u32>)>, KernelError> {
        bodies.iter().map(|&id| {
            let solid = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            Ok((id, self.kernel.boundary_edges(solid)))
        }).collect()
    }

    /// The faces of a body that look like fillets (Remove Fillets); with `seeds`, only the fillet
    /// chains holding those faces.
    pub fn fillet_faces(&self, body: BodyId, seeds: &[u32]) -> Result<Vec<u32>, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let faces = self.kernel.fillet_faces(solid, seeds);
        if faces.is_empty() {
            return Err(KernelError::Invalid(if seeds.is_empty() { "no fillets found on that body" } else { "those faces are not fillets" }));
        }
        Ok(faces)
    }

    pub fn commit_unify(&mut self, bodies: &[BodyId]) -> Result<(usize, usize), KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select the bodies to clean up")) }
        let mut done = Vec::new();
        let (mut faces, mut edges) = (0, 0);
        for &id in bodies {
            let solid = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let t = self.kernel.unify(solid)?;
            faces += self.kernel.face_count(solid).saturating_sub(self.kernel.face_count(&t.solid));
            edges += self.kernel.edge_count(solid).saturating_sub(self.kernel.edge_count(&t.solid));
            done.push((id, t));
        }
        self.checkpoint();
        for (id, t) in done { self.replace_traced(id, t); }
        Ok((faces, edges))
    }

    /// Plasticity's Dissolve on edges, as one undoable step: the faces either side of each edge
    /// merged into one. Returns how many faces went.
    pub fn commit_dissolve_edges(&mut self, body: BodyId, edges: &[u32]) -> Result<usize, KernelError> {
        if edges.is_empty() { return Err(KernelError::Invalid("select the edges to dissolve")) }
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = self.kernel.dissolve_edges(solid, edges)?;
        let faces = self.kernel.face_count(solid).saturating_sub(self.kernel.face_count(&t.solid));
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(faces)
    }

    /// Compute a Remove Face without changing the document.
    pub fn preview_remove_faces(&self, body: BodyId, faces: &[u32]) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        Ok(crate::solids::remove_faces(&self.kernel, solid, faces)?.solid)
    }

    /// Run a Remove Face as one undoable step; the faces that stay keep their refs.
    pub fn commit_remove_faces(&mut self, body: BodyId, faces: &[u32]) -> Result<BodyId, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = crate::solids::remove_faces(&self.kernel, solid, faces)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// A fillet's new size, without changing the document.
    pub fn preview_refillet(&self, body: BodyId, faces: &[u32], radius: f64) -> Result<K::Solid, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        Ok(crate::solids::refillet(&self.kernel, solid, faces, radius)?.solid)
    }

    /// A fillet's new size as one undoable step; the faces around it keep their refs.
    pub fn commit_refillet(&mut self, body: BodyId, faces: &[u32], radius: f64) -> Result<BodyId, KernelError> {
        let solid = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = crate::solids::refillet(&self.kernel, solid, faces, radius)?;
        self.checkpoint();
        self.replace_traced(body, t);
        Ok(body)
    }

    /// Plasticity's Cut, without changing the document: per body, its biggest piece (traced) and the rest.
    pub fn preview_cut(&self, bodies: &[BodyId], curves: &[CurveId], tools: &Tools) -> Result<Vec<(BodyId, Traced<K::Solid>, Vec<K::Solid>)>, KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select a solid to cut")) }
        let mut cutters = self.cutters(curves)?;
        // Curves given whole (Cut's Extend pieces), then Screen Space's one direction for them all.
        cutters.extend(tools.shapes.iter().map(|c| (c.path(), c.frame().normal)));
        if let Some(d) = tools.dir {
            let d = DVec3::from(d).normalize_or_zero();
            if d != DVec3::ZERO { for c in &mut cutters { c.1 = d } }
        }
        let sheets = self.sheets(tools)?;
        if cutters.is_empty() && sheets.is_empty() && tools.bodies.is_empty() { return Err(KernelError::Invalid("select curves, faces or a plane to cut with")) }
        bodies.iter().map(|&id| {
            let s = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let extra = self.extra(&sheets, tools, id)?;
            let (piece, rest) = self.kernel.cut(s, &cutters, &extra, SHEET)?;
            Ok((id, piece, rest))
        }).collect()
    }

    /// The faces and plane of `tools` as cutting sheets.
    fn sheets(&self, tools: &Tools) -> Result<Vec<K::Solid>, KernelError> {
        let mut out = Vec::new();
        for f in &tools.faces {
            let s = self.get(f.body).ok_or(KernelError::Invalid("that body no longer exists"))?;
            out.push(self.kernel.face_sheet(s, f.face, SHEET)?);
        }
        if let Some(p) = &tools.plane { out.push(self.kernel.plane_sheet(DVec3::from(p.origin), DVec3::from(p.normal), SHEET)?) }
        Ok(out)
    }

    /// The sheets and the tool bodies other than `target`, as the kernel takes them.
    fn extra<'a>(&'a self, sheets: &'a [K::Solid], tools: &Tools, target: BodyId) -> Result<Vec<&'a K::Solid>, KernelError> {
        self.extra_but(sheets, tools, target, &[])
    }

    /// [`Self::extra`] leaving out the bodies in `grown` (sheets carried on, among `sheets` already).
    fn extra_but<'a>(&'a self, sheets: &'a [K::Solid], tools: &Tools, target: BodyId, grown: &[BodyId]) -> Result<Vec<&'a K::Solid>, KernelError> {
        let mut out: Vec<&K::Solid> = sheets.iter().collect();
        for &b in tools.bodies.iter().filter(|&&b| b != target && !grown.contains(&b)) {
            out.push(self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?);
        }
        Ok(out)
    }

    /// Imprint Body Body's Complete Edge (Complete target, or Complete tool for the Imprint Tool
    /// pass): each sheet among the tool bodies carried straight on (Linear) past every open edge
    /// that points at the target, through it to its far side, so where it meets the target runs
    /// on to the target's own edges instead of stopping inside its faces. Edges that never meet
    /// the target stay as they are. Empty unless `tools.complete`. Returns the bodies grown and
    /// what they grew into.
    fn completed(&self, tools: &Tools, target: BodyId) -> Result<(Vec<BodyId>, Vec<K::Solid>), KernelError> {
        let (mut ids, mut out) = (Vec::new(), Vec::new());
        if !tools.complete { return Ok((ids, out)) }
        for &b in tools.bodies.iter().filter(|&&b| b != target) {
            let s = self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?;
            if !self.kernel.is_sheet(s) { continue }
            let reach: Vec<u32> = self.kernel.boundary_edges(s).into_iter()
                .filter(|&e| self.preview_extend_sheet_edges(b, &[e], 0.0, SheetExtension::Linear, Some(target), SheetLimit::Outside).is_ok())
                .collect();
            if reach.is_empty() { continue }
            if let Ok(g) = self.preview_extend_sheet_edges(b, &reach, 0.0, SheetExtension::Linear, Some(target), SheetLimit::Outside) {
                ids.push(b);
                out.push(g);
            }
        }
        Ok((ids, out))
    }

    /// The curves as cutting paths with their plane normals, for Cut and Imprint.
    fn cutters(&self, curves: &[CurveId]) -> Result<Vec<(Path, DVec3)>, KernelError> {
        curves.iter().map(|id| {
            let c = self.curve(*id).ok_or(KernelError::Invalid("that curve no longer exists"))?;
            Ok((c.path(), c.frame().normal))
        }).collect()
    }

    /// Plasticity's Imprint, without changing the document: the body with the numbered faces (all
    /// when `faces` is empty) split where the curves, projected along their normals, cross them.
    pub fn preview_imprint(&self, body: BodyId, faces: &[u32], curves: &[CurveId], tools: &Tools) -> Result<Traced<K::Solid>, KernelError> {
        self.preview_imprint_with(body, faces, curves, tools, None)
    }

    /// Imprint with Imprint Curve Body's projection options, when given: the curves carried along
    /// their normals (Normal) or one direction (Vector), forwards or both ways, seen faces only with
    /// Hide Occlusion, and carried on past their ends with Completion Edge. Other bodies imprint too.
    pub fn preview_imprint_with(&self, body: BodyId, faces: &[u32], curves: &[CurveId], tools: &Tools, projection: Option<&Projection>) -> Result<Traced<K::Solid>, KernelError> {
        if let Some(p) = projection {
            let mut cutters = self.cutters(curves)?;
            for c in &tools.shapes {
                c.check()?;
                cutters.push((c.path(), c.frame().normal));
            }
            if let Some(d) = p.dir {
                let d = DVec3::from(d);
                if !(d.length() > 1e-12) { return Err(KernelError::Invalid("the projection has no direction")) }
                for c in &mut cutters { c.1 = d.normalize(); }
            }
            let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let mut traced = if cutters.is_empty() { None } else {
                Some(self.kernel.imprint_projected(s, faces, &cutters, SHEET, p.both, p.hide, p.completion())?)
            };
            // Other bodies imprint where they meet the faces, after the curves.
            let mut sheets = self.sheets(tools)?;
            let (grown, more) = self.completed(tools, body)?;
            sheets.extend(more);
            let extra = self.extra_but(&sheets, tools, body, &grown)?;
            if !extra.is_empty() {
                let base = traced.as_ref().map(|t| &t.solid).unwrap_or(s);
                let faces = if traced.is_some() { &[][..] } else { faces };
                let next = self.kernel.imprint(base, faces, &[], &extra, SHEET)?;
                traced = Some(match traced { Some(t) => Traced { solid: next.solid, history: chain(&t.history, &next.history) }, None => next });
            }
            return traced.ok_or(KernelError::Invalid("select curves or another body to imprint"));
        }
        let mut cutters = self.cutters(curves)?;
        for c in &tools.shapes {
            c.check()?;
            cutters.push((c.path(), c.frame().normal));
        }
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let mut sheets = self.sheets(tools)?;
        let (grown, more) = self.completed(tools, body)?;
        sheets.extend(more);
        let extra = self.extra_but(&sheets, tools, body, &grown)?;
        if cutters.is_empty() && extra.is_empty() { return Err(KernelError::Invalid("select curves or another body to imprint")) }
        self.kernel.imprint(s, faces, &cutters, &extra, SHEET)
    }

    /// Imprint as one undoable step; `consume` also deletes the curves (the knife).
    pub fn commit_imprint(&mut self, body: BodyId, faces: &[u32], curves: &[CurveId], tools: &Tools, consume: bool) -> Result<BodyId, KernelError> {
        self.commit_imprint_with(body, faces, curves, tools, consume, None)
    }

    /// Imprint with projection options (see `preview_imprint_with`) as one undoable step.
    pub fn commit_imprint_with(&mut self, body: BodyId, faces: &[u32], curves: &[CurveId], tools: &Tools, consume: bool, projection: Option<&Projection>) -> Result<BodyId, KernelError> {
        let traced = self.preview_imprint_with(body, faces, curves, tools, projection)?;
        self.checkpoint();
        self.replace_traced(body, traced);
        if consume { for id in curves { self.state.curves.remove(id); } }
        Ok(body)
    }

    /// Plasticity's Offset Edge on curved faces or several faces, without changing the document:
    /// `edges` moved `distance` across the faces on `side` (0 or 1, 2 for both) and imprinted there.
    /// With `away`, the side is instead the one without that face.
    pub fn preview_offset_edges(&self, body: BodyId, edges: &[u32], distance: f64, side: u32, away: Option<u32>) -> Result<Traced<K::Solid>, KernelError> {
        self.preview_offset_edge_groups(body, &[(edges.to_vec(), side, away)], distance)
    }

    /// Offset Edge for several runs of edges at once (Offset Face Loop on several curved faces: each
    /// face's own edges, kept off the side with its `away` face), imprinted together in one go.
    pub fn preview_offset_edge_groups(&self, body: BodyId, groups: &[(Vec<u32>, u32, Option<u32>)], distance: f64) -> Result<Traced<K::Solid>, KernelError> {
        if groups.iter().all(|(e, _, _)| e.is_empty()) { return Err(KernelError::Invalid("select the edges to offset")) }
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let (mut all, mut tubes) = (Vec::new(), Vec::new());
        for (edges, side, away) in groups.iter().filter(|(e, _, _)| !e.is_empty()) {
            let (mut faces, mut tube) = self.kernel.offset_edge_tools(s, edges, distance, if away.is_some() { 0 } else { *side })?;
            if let Some(f) = away {
                if faces.contains(f) { (faces, tube) = self.kernel.offset_edge_tools(s, edges, distance, 1)? }
            }
            all.extend(faces);
            tubes.push(tube);
        }
        all.sort_unstable();
        all.dedup();
        let refs: Vec<&K::Solid> = tubes.iter().collect();
        self.kernel.imprint(s, &all, &[], &refs, SHEET)
    }

    /// Offset Edge for several runs as one undoable step.
    pub fn commit_offset_edge_groups(&mut self, body: BodyId, groups: &[(Vec<u32>, u32, Option<u32>)], distance: f64) -> Result<BodyId, KernelError> {
        let traced = self.preview_offset_edge_groups(body, groups, distance)?;
        self.checkpoint();
        self.replace_traced(body, traced);
        Ok(body)
    }

    /// Offset Edge on any faces as one undoable step.
    pub fn commit_offset_edges(&mut self, body: BodyId, edges: &[u32], distance: f64, side: u32, away: Option<u32>) -> Result<BodyId, KernelError> {
        let traced = self.preview_offset_edges(body, edges, distance, side, away)?;
        self.checkpoint();
        self.replace_traced(body, traced);
        Ok(body)
    }

    /// Plasticity's Project Curve Body, without changing the document: the curves carried along
    /// `dir` onto the body's numbered faces (all when empty), forwards only unless `both`, and only
    /// where seen along `dir` when `hide`.
    pub fn preview_project(&self, body: BodyId, faces: &[u32], curves: &[CurveId], dir: DVec3, both: bool, hide: bool) -> Result<Vec<Curve>, KernelError> {
        if curves.is_empty() { return Err(KernelError::Invalid("select the curves to project")) }
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let dir = dir.try_normalize().ok_or(KernelError::Invalid("the projection has no direction"))?;
        let paths: Vec<(Path, DVec3)> = self.cutters(curves)?.into_iter().map(|(p, _)| (p, dir)).collect();
        self.kernel.project(s, faces, &paths, SHEET, both, hide)?.iter().map(|p| Curve::from_nurbs(p, dir)).collect()
    }

    /// Plasticity's Isoparam, without changing the document: the curve on face `face` through
    /// `point` along the face's u (v held) or v, cut to the face.
    /// Plasticity's Deform Solid and Sheet, without changing the document: `bodies` wrapped from
    /// face `rface` of body `reference` onto face `tface` of body `target`.
    pub fn preview_deform(&self, bodies: &[BodyId], reference: BodyId, rface: u32, target: BodyId, tface: u32, opts: &crate::DeformOptions) -> Result<Vec<K::Solid>, KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select the solids or sheets to deform")) }
        let all = bodies.iter().map(|b| self.get(*b).ok_or(KernelError::Invalid("that body no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        // Along curves the reference and target are in the options, and the faces go unused.
        if !opts.along.is_empty() { return self.kernel.deform(&all, all[0], 0, all[0], 0, opts) }
        let r = self.get(reference).ok_or(KernelError::Invalid("the reference body no longer exists"))?;
        let t = self.get(target).ok_or(KernelError::Invalid("the target body no longer exists"))?;
        if bodies.contains(&target) { return Err(KernelError::Invalid("deform onto another body's face, not one being deformed")) }
        self.kernel.deform(&all, r, rface, t, tface, opts)
    }

    /// Deform Solid and Sheet as one undoable step. The bodies keep their ids, or with `keep` stay
    /// as they were and the deformed copies are new bodies. Returns the deformed bodies' ids.
    pub fn commit_deform(&mut self, bodies: &[BodyId], reference: BodyId, rface: u32, target: BodyId, tface: u32, opts: &crate::DeformOptions, keep: bool) -> Result<Vec<BodyId>, KernelError> {
        let made = self.preview_deform(bodies, reference, rface, target, tface, opts)?;
        self.checkpoint();
        if keep { return Ok(made.into_iter().map(|s| self.add_unrecorded(s)).collect()) }
        for (id, solid) in bodies.iter().zip(made) {
            self.replace_traced(*id, Traced { solid, history: History::default() });
        }
        Ok(bodies.to_vec())
    }

    /// Align Surface: the faces along an edge of `body` and their frames at `points` (see Kernel::edge_faces).
    pub fn edge_faces(&self, body: BodyId, edge: u32, points: &[DVec3]) -> Result<Vec<f64>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.edge_faces(s, edge, points)
    }

    /// [`Self::edge_faces`] on body `body`'s last fillet preview (`ghosts`).
    pub fn preview_edge_faces(&self, body: BodyId, edge: u32, points: &[DVec3]) -> Result<Vec<f64>, KernelError> {
        let s = self.ghosts.get(&body).ok_or(KernelError::Invalid("there is no preview to measure"))?;
        self.kernel.edge_faces(s, edge, points)
    }

    /// [`Self::edge_curvature`] on body `body`'s last fillet preview (`ghosts`).
    pub fn preview_edge_curvature(&self, body: BodyId, edge: u32, n: usize) -> Result<Vec<crate::CombTooth>, KernelError> {
        let s = self.ghosts.get(&body).ok_or(KernelError::Invalid("there is no preview to measure"))?;
        self.kernel.edge_curvature(s, edge, n)
    }

    /// Deform Curve: face coordinates of points on a face of `body`, or points from them (see Kernel::face_uvn).
    pub fn face_uvn(&self, body: BodyId, face: u32, map: bool, points: &[DVec3]) -> Result<([f64; 2], Vec<DVec3>), KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.face_uvn(s, face, map, points)
    }

    pub fn preview_isoparam(&self, body: BodyId, face: u32, point: DVec3, along_u: bool) -> Result<Curve, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let paths = self.kernel.isoparam(s, face, point, along_u)?;
        Curve::from_nurbs(paths.first().ok_or(KernelError::Invalid("the isoparam could not be found there"))?, DVec3::NEG_Y)
    }

    /// Plasticity's Isoparam, without changing the document: `face` of `body` split along u or v
    /// at `params` (0 to 1 across it), or through `point` when there are none.
    pub fn preview_isoparam_split(&self, body: BodyId, face: u32, along_u: bool, point: DVec3, params: &[f64], subdivide: bool) -> Result<Traced<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.isoparam_split(s, face, along_u, point, params, subdivide)
    }

    /// Isoparam's edges as one undoable step.
    pub fn commit_isoparam_split(&mut self, body: BodyId, face: u32, along_u: bool, point: DVec3, params: &[f64], subdivide: bool) -> Result<BodyId, KernelError> {
        let traced = self.preview_isoparam_split(body, face, along_u, point, params, subdivide)?;
        self.checkpoint();
        self.replace_traced(body, traced);
        Ok(body)
    }

    /// Plasticity's Project Body Body, without changing the document: the curves where two bodies meet.
    pub fn preview_meet(&self, a: BodyId, b: BodyId) -> Result<Vec<Curve>, KernelError> {
        if a == b { return Err(KernelError::Invalid("select two different bodies")) }
        let (sa, sb) = (self.get(a), self.get(b));
        let (Some(sa), Some(sb)) = (sa, sb) else { return Err(KernelError::Invalid("that body no longer exists")) };
        // Curves that are not flat get a plane facing up.
        self.kernel.meet(sa, sb)?.iter().map(|p| Curve::from_nurbs(p, DVec3::NEG_Y)).collect()
    }

    /// Where the plane through `origin` square to `normal` crosses the numbered faces of `body`
    /// (every face when empty): curves lying in the plane. Cut Curve cuts with faces by these.
    pub fn preview_section(&self, body: BodyId, faces: &[u32], origin: DVec3, normal: DVec3) -> Result<Vec<Curve>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if !(normal.length() > 1e-12) { return Err(KernelError::Invalid("the plane has no direction")) }
        let normal = normal.normalize();
        let plane = self.kernel.plane_sheet(origin, normal, SHEET)?;
        let count = self.kernel.face_count(s) as u32;
        let mut out = vec![];
        if faces.is_empty() || count == 1 {
            if let Ok(paths) = self.kernel.meet(s, &plane) { for p in paths { out.push(Curve::from_nurbs(&p, -normal)?) } }
            return Ok(out);
        }
        let sheets = self.kernel.unjoin(s, true)?;
        for &f in faces {
            let face = sheets.get(f as usize).ok_or(KernelError::Invalid("that face no longer exists"))?;
            // A face the plane misses gives nothing, not an error.
            if let Ok(paths) = self.kernel.meet(face, &plane) { for p in paths { out.push(Curve::from_nurbs(&p, -normal)?) } }
        }
        Ok(out)
    }

    /// Plasticity's Project Curve Curve, without changing the document: where the two curves'
    /// sheets, each swept along its own plane's normal, meet.
    pub fn preview_project_curves(&self, a: CurveId, b: CurveId) -> Result<Vec<Curve>, KernelError> {
        let cs = self.cutters(&[a, b])?;
        if a == b { return Err(KernelError::Invalid("select two different curves")) }
        let dir = cs[0].1;
        self.kernel.project_curve_curve(&cs[0], &cs[1], SHEET)?.iter().map(|p| Curve::from_nurbs(p, -dir)).collect()
    }

    /// Plasticity's Project Outline, without changing the document: the body's outline seen along
    /// the plane's normal, as flat curves on the plane.
    pub fn preview_outline(&self, body: BodyId, origin: DVec3, normal: DVec3, x: DVec3) -> Result<Vec<Curve>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let normal = normal.try_normalize().ok_or(KernelError::Invalid("the plane has no direction"))?;
        let x = x.reject_from(normal).try_normalize().ok_or(KernelError::Invalid("the plane's x lies along its normal"))?;
        self.kernel.project_outline(s, origin, normal, x)?.iter().map(|p| Curve::from_nurbs(p, -normal)).collect()
    }

    /// Any of the Project previews' curves added as one undoable step. The curves projected stay.
    pub fn commit_project(&mut self, curves: Vec<Curve>) -> Result<Vec<CurveId>, KernelError> {
        if curves.is_empty() { return Err(KernelError::Invalid("nothing was projected")) }
        self.commit_curves(curves)
    }

    /// Plasticity's Bridge Surface, without changing the document: a sheet from edge `a` to edge
    /// `b` (each a body and its edge number), tangent to their faces, with `tension`.
    pub fn preview_bridge_surface(&self, a: (BodyId, u32), b: (BodyId, u32), tension: f64) -> Result<K::Solid, KernelError> {
        if a == b { return Err(KernelError::Invalid("select two different edges")) }
        let sa = self.get(a.0).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let sb = self.get(b.0).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.bridge_surface((sa, a.1), (sb, b.1), a.0 == b.0, tension)
    }

    /// Bridge Surface as one undoable step: the sheet becomes a body of its own.
    pub fn commit_bridge_surface(&mut self, a: (BodyId, u32), b: (BodyId, u32), tension: f64) -> Result<BodyId, KernelError> {
        let sheet = self.preview_bridge_surface(a, b, tension)?;
        Ok(self.add(sheet))
    }

    /// A live Bridge Surface made again from its edges: the sheet `id` replaced by the new bridge,
    /// keeping its id, in one undo step.
    pub fn commit_bridge_surface_replacing(&mut self, id: BodyId, a: (BodyId, u32), b: (BodyId, u32), tension: f64) -> Result<BodyId, KernelError> {
        if !self.state.bodies.contains_key(&id) { return Err(KernelError::Invalid("that body no longer exists")) }
        let sheet = self.preview_bridge_surface(a, b, tension)?;
        self.checkpoint();
        let refs = self.new_refs(&sheet);
        self.state.bodies.insert(id, Rc::new(Body { solid: sheet, refs }));
        Ok(id)
    }

    /// Plasticity's Bridge Surface between crossing sheets `a` and `b`, without changing the
    /// document: what becomes of each sheet and the new bridge body (see [`Kernel::sheet_fillet`]),
    /// and which of the three to show.
    pub fn preview_sheet_bridge(&self, a: BodyId, b: BodyId, width: f64, chamfer: bool, sense: [bool; 2], trim: u8) -> Result<([Option<K::Solid>; 3], usize), KernelError> {
        if a == b { return Err(KernelError::Invalid("select two different sheets")) }
        let sa = self.get(a).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let sb = self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let out = self.kernel.sheet_fillet(sa, sb, width, chamfer, sense, trim)?;
        // Shown: the joined sheet, the bridge alone, or the wall trimmed and sewn to it (the one
        // with more than its own face).
        let shown = match trim {
            0 => 0,
            3 => 2,
            _ => (0..2).find(|&i| out[i].as_ref().map_or(false, |s| self.kernel.face_count(s) > 1)).unwrap_or(0),
        };
        Ok((out, shown))
    }

    /// Bridge Surface between crossing sheets as one undoable step: each sheet replaced by what it
    /// became (or gone), and the bridge a body of its own where it stands alone. Returns the body
    /// holding the bridge.
    pub fn commit_sheet_bridge(&mut self, a: BodyId, b: BodyId, width: f64, chamfer: bool, sense: [bool; 2], trim: u8) -> Result<BodyId, KernelError> {
        Ok(self.commit_sheet_bridge_replacing(None, a, b, width, chamfer, sense, trim)?.0)
    }

    /// [`Self::commit_sheet_bridge`] where the bridge takes the place of body `replace`, the bridge
    /// made before, and keeps its id (a live link's remake). Returns the shown body and the bridge's
    /// own body, where it stands alone.
    pub fn commit_sheet_bridge_replacing(&mut self, replace: Option<BodyId>, a: BodyId, b: BodyId, width: f64, chamfer: bool, sense: [bool; 2], trim: u8) -> Result<(BodyId, Option<BodyId>), KernelError> {
        let ([na, nb, bridge], shown) = self.preview_sheet_bridge(a, b, width, chamfer, sense, trim)?;
        if let Some(id) = replace {
            if bridge.is_none() { return Err(KernelError::Invalid("the walls no longer leave a bridge of its own")) }
            if id == a || id == b || self.get(id).is_none() { return Err(KernelError::Invalid("that body no longer exists")) }
        }
        self.checkpoint();
        for (id, new) in [(a, na), (b, nb)] {
            match new {
                Some(s) => self.replace_traced(id, Traced { solid: s, history: History::default() }),
                None => { self.state.bodies.remove(&id); }
            }
        }
        let added = bridge.map(|s| match replace {
            Some(id) => { self.replace_traced(id, Traced { solid: s, history: History::default() }); id }
            None => self.add_unrecorded(s),
        });
        Ok((match shown { 2 => added.unwrap_or(a), 1 => b, _ => a }, added))
    }

    /// Plasticity's Thicken, without changing the document: sheet `body` made solid.
    pub fn preview_thicken(&self, body: BodyId, front: f64, back: f64) -> Result<K::Solid, KernelError> {
        let sheet = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.thicken(sheet, front, back)
    }

    /// Thicken as one undoable step: the sheet becomes the solid, keeping its body.
    pub fn commit_thicken(&mut self, body: BodyId, front: f64, back: f64) -> Result<BodyId, KernelError> {
        let solid = self.preview_thicken(body, front, back)?;
        self.checkpoint();
        self.replace_traced(body, Traced { solid, history: History::default() });
        Ok(body)
    }

    /// Plasticity's Thicken Face, without changing the document: `faces` of `body` made a solid of
    /// their own, `front` along their normals (out of the body) and `back` behind them. On a sheet the
    /// faces are copied into a sheet of their own and thickened.
    pub fn preview_thicken_faces(&self, body: BodyId, faces: &[u32], front: f64, back: f64) -> Result<K::Solid, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to thicken")) }
        if !self.kernel.is_sheet(s) { return self.kernel.thicken_faces(s, faces, front, back) }
        // A body of one face is its own sheet.
        if self.kernel.face_count(s) == 1 {
            if faces != [0] { return Err(KernelError::Invalid("no such face")) }
            return self.kernel.thicken(s, front, back);
        }
        let mut pieces: Vec<Option<K::Solid>> = self.kernel.unjoin(s, true)?.into_iter().map(Some).collect();
        let mut picked = vec![];
        for &f in faces {
            let piece = pieces.get_mut(f as usize).ok_or(KernelError::Invalid("no such face"))?;
            picked.push(piece.take().ok_or(KernelError::Invalid("a face is picked twice"))?);
        }
        let sheet = if picked.len() == 1 { picked.pop().unwrap() } else { self.kernel.join_sheets(&picked.iter().collect::<Vec<_>>())? };
        self.kernel.thicken(&sheet, front, back)
    }

    /// Thicken Face as one undoable step: the solid is a new body and the faces' body stays.
    pub fn commit_thicken_faces(&mut self, body: BodyId, faces: &[u32], front: f64, back: f64) -> Result<BodyId, KernelError> {
        let solid = self.preview_thicken_faces(body, faces, front, back)?;
        Ok(self.add(solid))
    }

    /// Plasticity's Toggle Surface Curvature: `n + 1` comb teeth along edge `edge` of `body`.
    pub fn edge_curvature(&self, body: BodyId, edge: u32, n: usize) -> Result<Vec<crate::CombTooth>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.edge_curvature(s, edge, n)
    }

    /// Plasticity's Constrained Surface, without changing the document: the sheet of the surface
    /// the UI fitted through the clicked points, as `Kernel::spline_sheet` numbers.
    pub fn preview_spline_sheet(&self, data: &[f64]) -> Result<K::Solid, KernelError> {
        self.kernel.spline_sheet(data)
    }

    /// Several B-spline patches (an N-sided fill's) sewn into one sheet, without changing the document.
    pub fn preview_spline_sheets(&self, data: &[f64], more: &[Vec<f64>]) -> Result<K::Solid, KernelError> {
        if more.is_empty() { return self.preview_spline_sheet(data) }
        let mut sheets = vec![self.kernel.spline_sheet(data)?];
        for d in more { sheets.push(self.kernel.spline_sheet(d)?); }
        let refs: Vec<&K::Solid> = sheets.iter().collect();
        self.kernel.join_sheets(&refs)
    }

    /// Constrained Surface as one undoable step: the sheet is a new body.
    pub fn commit_spline_sheet(&mut self, data: &[f64]) -> Result<BodyId, KernelError> {
        self.commit_spline_sheets(data, &[])
    }

    /// An N-sided fill's patches sewn into one sheet, a new body, as one undoable step.
    pub fn commit_spline_sheets(&mut self, data: &[f64], more: &[Vec<f64>]) -> Result<BodyId, KernelError> {
        let sheet = self.preview_spline_sheets(data, more)?;
        self.checkpoint();
        Ok(self.add_unrecorded(sheet))
    }

    /// Square's Refit: the sheet `id` replaced by the fitted one, keeping its id, in one undo step.
    pub fn commit_spline_sheets_replacing(&mut self, id: BodyId, data: &[f64], more: &[Vec<f64>]) -> Result<BodyId, KernelError> {
        if !self.state.bodies.contains_key(&id) { return Err(KernelError::Invalid("that body no longer exists")) }
        let sheet = self.preview_spline_sheets(data, more)?;
        self.checkpoint();
        let refs = self.new_refs(&sheet);
        self.state.bodies.insert(id, Rc::new(Body { solid: sheet, refs }));
        Ok(id)
    }

    /// The Blender bridge's Outbox as one undoable step: each item is B-spline patches sewn into one
    /// sheet (a SubD cage PolySplines turned into NURBS, as `Kernel::spline_sheet` numbers) or a plain
    /// mesh (`Kernel::polyhedron` numbers), a new body or, when it names one that still exists, put in
    /// that body's place keeping its id (an object uploaded again). Items that fail come back as their
    /// error and the others still go in; when none goes in, nothing changes.
    pub fn commit_incoming(&mut self, items: &[Incoming]) -> Vec<Result<BodyId, KernelError>> {
        let made: Vec<Result<K::Solid, KernelError>> = items
            .iter()
            .map(|it| match &it.mesh {
                Some(mesh) => self.kernel.polyhedron(mesh),
                None => self.preview_spline_sheets(&it.data, &it.more),
            })
            .collect();
        if made.iter().any(|m| m.is_ok()) { self.checkpoint() }
        made.into_iter()
            .zip(items)
            .map(|(m, it)| {
                let solid = m?;
                match it.replace.filter(|id| self.state.bodies.contains_key(id)) {
                    Some(id) => {
                        let refs = self.new_refs(&solid);
                        self.state.bodies.insert(id, Rc::new(Body { solid, refs }));
                        Ok(id)
                    }
                    None => Ok(self.add_unrecorded(solid)),
                }
            })
            .collect()
    }

    /// Plasticity's Untrim, without changing the document: for each of `faces` of `body`, a sheet
    /// of the whole surface under it, with the face's edges imprinted when `keep_edges`.
    pub fn preview_untrim(&self, body: BodyId, faces: &[u32], keep_edges: bool) -> Result<Vec<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to untrim")) }
        faces.iter().map(|&f| self.kernel.untrim_face(s, f, keep_edges)).collect()
    }

    /// Untrim as one undoable step: each sheet is a body of its own and the faces' body stays.
    pub fn commit_untrim(&mut self, body: BodyId, faces: &[u32], keep_edges: bool) -> Result<Vec<BodyId>, KernelError> {
        let sheets = self.preview_untrim(body, faces, keep_edges)?;
        self.checkpoint();
        Ok(sheets.into_iter().map(|s| self.add_unrecorded(s)).collect())
    }

    /// Plasticity's Unwrap Face, without changing the document: each of `faces` of `body` laid flat.
    pub fn preview_unwrap(&self, body: BodyId, faces: &[u32]) -> Result<Vec<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to unwrap")) }
        faces.iter().map(|&f| self.kernel.unwrap_face(s, f)).collect()
    }

    /// Unwrap as one undoable step: each flat sheet is a body of its own and the faces' body stays.
    pub fn commit_unwrap(&mut self, body: BodyId, faces: &[u32]) -> Result<Vec<BodyId>, KernelError> {
        let sheets = self.preview_unwrap(body, faces)?;
        self.checkpoint();
        Ok(sheets.into_iter().map(|s| self.add_unrecorded(s)).collect())
    }

    /// Plasticity's Subdivide on `faces` of `body` as one undoable step: their spans doubled and
    /// their degree raised by one (the manual: surfaces gain a degree and spans), shape unchanged.
    /// Faces and edges keep their numbers and refs.
    pub fn commit_subdivide_faces(&mut self, body: BodyId, faces: &[u32]) -> Result<(), KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to subdivide")) }
        let split = self.kernel.subdivide_faces(s, faces)?;
        let (solid, _) = self.kernel.raise_faces(&split, faces)?;
        let refs = self.state.bodies.get(&body).ok_or(KernelError::Invalid("that body no longer exists"))?.refs.clone();
        self.checkpoint();
        self.state.bodies.insert(body, Rc::new(Body { solid, refs }));
        Ok(())
    }

    /// Surface control points of `body` moved, without changing the document: (face, pole, offset) each.
    pub fn preview_move_face_poles(&self, body: BodyId, moves: &[(u32, u32, DVec3)]) -> Result<K::Solid, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if moves.is_empty() { return Err(KernelError::Invalid("select the face's control points to move")) }
        if moves.iter().any(|m| !m.2.is_finite()) { return Err(KernelError::Invalid("the move must be a number")) }
        self.kernel.move_face_poles(s, moves)
    }

    /// Moving surface control points as one undoable step. Faces and edges keep their numbers and refs.
    pub fn commit_move_face_poles(&mut self, body: BodyId, moves: &[(u32, u32, DVec3)]) -> Result<(), KernelError> {
        self.commit_move_face_poles_many(&[(body, moves.to_vec())])
    }

    /// Surface control points of several bodies moved as one undo step; nothing changes if any fails.
    pub fn commit_move_face_poles_many(&mut self, all: &[(BodyId, Vec<(u32, u32, DVec3)>)]) -> Result<(), KernelError> {
        let mut made = Vec::new();
        for (body, moves) in all {
            let solid = self.preview_move_face_poles(*body, moves)?;
            let refs = self.state.bodies.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?.refs.clone();
            made.push((*body, Body { solid, refs }));
        }
        self.checkpoint();
        for (body, b) in made {
            self.state.bodies.insert(body, Rc::new(b));
        }
        Ok(())
    }

    /// Plasticity's Rebuild Face, without changing the document: `faces` of `body` given new
    /// B-spline surfaces, with what each became.
    pub fn preview_rebuild_faces(&self, body: BodyId, faces: &[u32], how: &FaceRebuild) -> Result<(K::Solid, Vec<RebuiltFace>), KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to rebuild")) }
        self.kernel.rebuild_faces(s, faces, how)
    }

    /// Rebuild Face as one undoable step. Faces and edges keep their numbers and refs.
    pub fn commit_rebuild_faces(&mut self, body: BodyId, faces: &[u32], how: &FaceRebuild) -> Result<Vec<RebuiltFace>, KernelError> {
        let (solid, info) = self.preview_rebuild_faces(body, faces, how)?;
        let refs = self.state.bodies.get(&body).ok_or(KernelError::Invalid("that body no longer exists"))?.refs.clone();
        self.checkpoint();
        self.state.bodies.insert(body, Rc::new(Body { solid, refs }));
        Ok(info)
    }

    /// Plasticity's Match Face, without changing the document: `faces` of `body` replaced by the
    /// surface of face `tface` of body `target`, with Plasticity's grow mode for an inner face matched
    /// past the body's outer wall.
    /// solver: "constrained" (default) or "xnurbs" - the method for solving the surface match
    /// skew: -1 to 1, how the sheet's UV flow is biased along the matched edge
    pub fn preview_match_faces(&self, body: BodyId, faces: &[u32], target: BodyId, tface: u32, grow: Grow, solver: &str, skew: f64) -> Result<K::Solid, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let t = self.get(target).ok_or(KernelError::Invalid("the target body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to match")) }
        if target == body && faces.contains(&tface) { return Err(KernelError::Invalid("match the faces to another face, not one of themselves")) }
        match_faces_grow(&self.kernel, s, faces, t, tface, grow, (target == body).then_some(tface), solver, skew)
    }

    /// Match Face as one undoable step: the body keeps its id.
    /// solver: "constrained" (default) or "xnurbs" - the method for solving the surface match
    /// skew: -1 to 1, how the sheet's UV flow is biased along the matched edge
    pub fn commit_match_faces(&mut self, body: BodyId, faces: &[u32], target: BodyId, tface: u32, grow: Grow, solver: &str, skew: f64) -> Result<BodyId, KernelError> {
        let solid = self.preview_match_faces(body, faces, target, tface, grow, solver, skew)?;
        self.checkpoint();
        self.replace_traced(body, Traced { solid, history: History::default() });
        Ok(body)
    }

    /// Plasticity's Raise Surface Degree as one undoable step, on `faces` of `body` (all its faces
    /// when empty). Faces and edges keep their numbers and refs.
    pub fn commit_raise_faces(&mut self, body: BodyId, faces: &[u32]) -> Result<Vec<RebuiltFace>, KernelError> {
        let b = self.state.bodies.get(&body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let all: Vec<u32> = if faces.is_empty() { (0..self.kernel.face_count(&b.solid) as u32).collect() } else { faces.to_vec() };
        let (solid, info) = self.kernel.raise_faces(&b.solid, &all)?;
        let refs = b.refs.clone();
        self.checkpoint();
        self.state.bodies.insert(body, Rc::new(Body { solid, refs }));
        Ok(info)
    }

    /// Plasticity's Remove Nominal Surface as one undoable step, on `faces` of `body`: each made a
    /// B-spline at degree 3 (no degree raised). Faces and edges keep their numbers and refs.
    pub fn commit_nominal_faces(&mut self, body: BodyId, faces: &[u32]) -> Result<Vec<RebuiltFace>, KernelError> {
        let b = self.state.bodies.get(&body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if faces.is_empty() { return Err(KernelError::Invalid("select the faces to remove the nominal surface of")) }
        let (solid, info) = self.kernel.nominal_faces(&b.solid, faces)?;
        let refs = b.refs.clone();
        self.checkpoint();
        self.state.bodies.insert(body, Rc::new(Body { solid, refs }));
        Ok(info)
    }

    /// Plasticity's Extend Sheet, without changing the document: sheet `body` grown past its open `edge`,
    /// by `distance` or, with `limit`, until it meets that body (how, per `outside`: Minimal, Outside or Inside).
    pub fn preview_extend_sheet(&self, body: BodyId, edge: u32, distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<K::Solid, KernelError> {
        self.preview_extend_sheet_edges(body, &[edge], distance, shape, limit, outside)
    }

    /// Extend Sheet on one or more open edges of the sheet, one after another: each later edge is
    /// found again in the grown sheet as the edge through its old middle (extending one side only
    /// lengthens the sides beside it, so the old stretch stays on them).
    pub fn preview_extend_sheet_edges(&self, body: BodyId, edges: &[u32], distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<K::Solid, KernelError> {
        let sheet = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let target = match limit {
            Some(t) if t == body => return Err(KernelError::Invalid("limit the sheet by another body, not itself")),
            Some(t) => Some(self.get(t).ok_or(KernelError::Invalid("the limiting body no longer exists"))?),
            None => None,
        };
        let grow = |s: &K::Solid, e: u32| match target {
            Some(t) => self.kernel.extend_sheet_to(s, e, t, shape, outside),
            None => self.kernel.extend_sheet(s, e, distance, shape),
        };
        let (&first, rest) = edges.split_first().ok_or(KernelError::Invalid("select the sheet's edges to extend"))?;
        let mids = rest.iter().map(|&e| self.edge_middle(sheet, e)).collect::<Result<Vec<_>, _>>()?;
        let mut out = grow(sheet, first)?;
        for m in mids {
            let e = self.edge_through(&out, m)?;
            out = grow(&out, e)?;
        }
        Ok(out)
    }

    /// The point halfway along edge `e` of `s`.
    fn edge_middle(&self, s: &K::Solid, e: u32) -> Result<DVec3, KernelError> {
        let t = self.kernel.edge_curvature(s, e, 2)?;
        Ok(DVec3::from(t.get(1).ok_or(KernelError::Invalid("that edge is a single point"))?.at))
    }

    /// The edge of `s` that passes through (nearest) `p`.
    fn edge_through(&self, s: &K::Solid, p: DVec3) -> Result<u32, KernelError> {
        let mut best = (f64::MAX, None);
        for e in 0..self.kernel.edge_count(s) as u32 {
            let Ok(t) = self.kernel.edge_curvature(s, e, 64) else { continue };
            for w in t.windows(2) {
                let (a, b) = (DVec3::from(w[0].at), DVec3::from(w[1].at));
                let ab = b - a;
                let f = if ab.length_squared() > 0.0 { ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0) } else { 0.0 };
                let d = (a + ab * f).distance(p);
                if d < best.0 { best = (d, Some(e)) }
            }
        }
        best.1.ok_or(KernelError::Invalid("an edge to extend was lost on the way"))
    }

    /// Extend Sheet with Modify off (inferred), without changing the document: only what the
    /// extension adds, a sheet of its own; the original is left as it is.
    pub fn preview_extension_edges(&self, body: BodyId, edges: &[u32], distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<K::Solid, KernelError> {
        let grown = self.preview_extend_sheet_edges(body, edges, distance, shape, limit, outside)?;
        let sheet = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.extension_only(sheet, &grown)
    }

    /// Extend Sheet with Modify off as one undoable step: the extension a new body.
    pub fn commit_extension_edges(&mut self, body: BodyId, edges: &[u32], distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<BodyId, KernelError> {
        let piece = self.preview_extension_edges(body, edges, distance, shape, limit, outside)?;
        Ok(self.add(piece))
    }

    /// Extend Sheet as one undoable step: the sheet keeps its body.
    pub fn commit_extend_sheet(&mut self, body: BodyId, edge: u32, distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<BodyId, KernelError> {
        self.commit_extend_sheet_edges(body, &[edge], distance, shape, limit, outside)
    }

    /// Extend Sheet on several edges as one undoable step.
    pub fn commit_extend_sheet_edges(&mut self, body: BodyId, edges: &[u32], distance: f64, shape: SheetExtension, limit: Option<BodyId>, outside: SheetLimit) -> Result<BodyId, KernelError> {
        let sheet = self.preview_extend_sheet_edges(body, edges, distance, shape, limit, outside)?;
        self.checkpoint();
        self.replace_traced(body, Traced { solid: sheet, history: History::default() });
        Ok(body)
    }

    /// Plasticity's Join for sheets, without changing the document.
    pub fn preview_join_sheets(&self, bodies: &[BodyId]) -> Result<K::Solid, KernelError> {
        let mut ids = bodies.to_vec();
        ids.dedup();
        if ids.len() < 2 { return Err(KernelError::Invalid("select two or more sheets to join")) }
        let sheets = ids.iter().map(|&b| self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        self.kernel.join_sheets(&sheets)
    }

    /// Join as one undoable step: the first body becomes the joined one, the others go.
    pub fn commit_join_sheets(&mut self, bodies: &[BodyId]) -> Result<BodyId, KernelError> {
        let joined = self.preview_join_sheets(bodies)?;
        self.checkpoint();
        self.replace_traced(bodies[0], Traced { solid: joined, history: History::default() });
        for id in &bodies[1..] { if *id != bodies[0] { self.state.bodies.remove(id); } }
        Ok(bodies[0])
    }

    /// Plasticity's Unjoin, without changing the document: the pieces `body` comes apart into.
    pub fn preview_unjoin(&self, body: BodyId, faces: bool) -> Result<Vec<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        self.kernel.unjoin(s, faces)
    }

    /// Unjoin as one undoable step: `body` keeps the first piece and the rest become new bodies.
    pub fn commit_unjoin(&mut self, body: BodyId, faces: bool) -> Result<Vec<BodyId>, KernelError> {
        let pieces = self.preview_unjoin(body, faces)?;
        self.commit_pieces(body, pieces)
    }

    /// Plasticity's Unjoin Faces: only the `picked` faces of `body` come away. The rest of the body
    /// stays one sheet (first), and the picked faces become sheets, faces that touch sewn together.
    /// With every face picked, each face is a sheet of its own.
    pub fn preview_unjoin_faces(&self, body: BodyId, picked: &[u32]) -> Result<Vec<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if picked.is_empty() { return Err(KernelError::Invalid("select the faces to unjoin")) }
        let faces = self.kernel.unjoin(s, true)?;
        if picked.iter().any(|&f| f as usize >= faces.len()) { return Err(KernelError::Invalid("that face no longer exists")) }
        let (mut rest, mut away) = (vec![], vec![]);
        for (i, f) in faces.into_iter().enumerate() {
            if picked.contains(&(i as u32)) { away.push(f) } else { rest.push(f) }
        }
        if rest.is_empty() { return Ok(away) }
        let mut out = self.sew_touching(rest);
        out.extend(self.sew_touching(away));
        Ok(out)
    }

    /// Unjoin Faces as one undoable step: `body` keeps the rest of itself, the picked faces are new bodies.
    pub fn commit_unjoin_faces(&mut self, body: BodyId, picked: &[u32]) -> Result<Vec<BodyId>, KernelError> {
        let pieces = self.preview_unjoin_faces(body, picked)?;
        self.commit_pieces(body, pieces)
    }

    /// Delete Face where the gap can't heal: the `picked` faces of `body` taken away and the rest
    /// left open, as one sheet (or one per piece that no longer touches). One undoable step; the
    /// body keeps its id for the first sheet.
    pub fn commit_delete_faces_open(&mut self, body: BodyId, picked: &[u32]) -> Result<Vec<BodyId>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if picked.is_empty() { return Err(KernelError::Invalid("select the faces to delete")) }
        let faces = self.kernel.unjoin(s, true)?;
        if picked.iter().any(|&f| f as usize >= faces.len()) { return Err(KernelError::Invalid("that face no longer exists")) }
        let rest: Vec<_> = faces.into_iter().enumerate().filter(|(i, _)| !picked.contains(&(*i as u32))).map(|(_, f)| f).collect();
        if rest.is_empty() { return Err(KernelError::Invalid("that would delete every face; delete the body instead")) }
        let pieces = self.sew_touching(rest);
        self.commit_pieces(body, pieces)
    }

    /// Plasticity's Duplicate of faces: the `picked` faces of `body` copied as new sheets (faces that
    /// touch sewn together), the body left as it is. One undoable step; returns the new bodies.
    pub fn commit_copy_faces(&mut self, body: BodyId, picked: &[u32]) -> Result<Vec<BodyId>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if picked.is_empty() { return Err(KernelError::Invalid("select the faces to duplicate")) }
        let copies = match self.kernel.unjoin(s, true) {
            Ok(faces) => {
                if picked.iter().any(|&f| f as usize >= faces.len()) { return Err(KernelError::Invalid("that face no longer exists")) }
                let away = faces.into_iter().enumerate().filter(|(i, _)| picked.contains(&(*i as u32))).map(|(_, f)| f).collect();
                self.sew_touching(away)
            }
            // A body of one face: the copy is the whole of it.
            Err(_) if picked == [0] => vec![self.kernel.transform(s, &Motion::translation(DVec3::ZERO))],
            Err(e) => return Err(e),
        };
        self.checkpoint();
        Ok(copies.into_iter().map(|c| self.add_unrecorded(c)).collect())
    }

    /// Face sheets sewn into as few sheets as they make: one when they all meet, else one per
    /// group of faces that touch, edge to edge.
    fn sew_touching(&self, faces: Vec<K::Solid>) -> Vec<K::Solid> {
        if faces.len() < 2 { return faces }
        if let Ok(one) = self.kernel.join_sheets(&faces.iter().collect::<Vec<_>>()) { return vec![one] }
        let mut left = faces;
        let mut out = vec![];
        while !left.is_empty() {
            let mut group = vec![left.remove(0)];
            loop {
                let before = group.len();
                let mut i = 0;
                while i < left.len() {
                    let mut trial: Vec<&K::Solid> = group.iter().collect();
                    trial.push(&left[i]);
                    if self.kernel.join_sheets(&trial).is_ok() { group.push(left.remove(i)) } else { i += 1 }
                }
                if group.len() == before { break }
            }
            if group.len() == 1 { out.extend(group) } else {
                match self.kernel.join_sheets(&group.iter().collect::<Vec<_>>()) {
                    Ok(one) => out.push(one),
                    Err(_) => out.extend(group),
                }
            }
        }
        out
    }

    /// `body` replaced by the first of `pieces` and the rest added, as one undo step.
    fn commit_pieces(&mut self, body: BodyId, pieces: Vec<K::Solid>) -> Result<Vec<BodyId>, KernelError> {
        let mut pieces = pieces.into_iter();
        let first = pieces.next().ok_or(KernelError::NoOp)?;
        self.checkpoint();
        self.replace_traced(body, Traced { solid: first, history: History::default() });
        let mut ids = vec![body];
        ids.extend(pieces.map(|p| self.add_unrecorded(p)));
        Ok(ids)
    }

    /// Plasticity's Pipe, without changing the document: a tube along each curve.
    pub fn preview_pipe(&self, curves: &[CurveId], radius: f64, thickness: f64, sides: u32) -> Result<Vec<K::Solid>, KernelError> {
        self.preview_pipe_with(&curves.iter().map(|&c| c.into()).collect::<Vec<GuideRef>>(), radius, thickness, sides, 0.0, 1.0, None)
    }

    /// Pipe with an Angle (radians) for a polygon section and an end Scale.
    /// Each path is a drawn curve, or a curve given whole (its ends moved by Distance 1 and 2).
    pub fn preview_pipe_with(&self, curves: &[GuideRef], radius: f64, thickness: f64, sides: u32, angle: f64, scale: f64, profile: Option<&GuideRef>) -> Result<Vec<K::Solid>, KernelError> {
        if curves.is_empty() { return Err(KernelError::Invalid("select the curves to run pipes along")) }
        let custom = profile.map(|p| self.pipe_profile(p)).transpose()?;
        self.guide_paths(curves)?.iter().map(|path| {
            let tube = crate::form::pipe_section(&self.kernel, path, radius, thickness, sides, angle, scale, custom.as_ref().map(|(p, c)| (p, *c)))?;
            if !self.kernel.is_valid(&tube) || self.kernel.solid_count(&tube) == 0 {
                return Err(KernelError::Invalid("the pipe crosses itself; use a smaller radius"));
            }
            Ok(tube)
        }).collect()
    }

    /// Pipe's custom profile: a closed curve as a profile, with its area centre in its own plane.
    fn pipe_profile(&self, p: &GuideRef) -> Result<(Profile, (f64, f64)), KernelError> {
        let c = match p { GuideRef::Drawn(id) => self.curve(*id).cloned().ok_or(KernelError::Invalid("that profile no longer exists"))?, GuideRef::Shape(c) => c.clone() };
        let profile = c.profile().ok_or(KernelError::Invalid("the profile must be a closed curve"))?;
        let f = c.frame();
        let pts: Vec<(f64, f64)> = self.kernel.sample(&c.path(), 512)?.iter().map(|q| ((*q - f.origin).dot(f.x), (*q - f.origin).dot(f.y()))).collect();
        // The area centre of the sampled outline (shoelace).
        let (mut a, mut cx, mut cy) = (0.0, 0.0, 0.0);
        for i in 0..pts.len() {
            let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
            let w = p.0 * q.1 - q.0 * p.1;
            a += w; cx += (p.0 + q.0) * w; cy += (p.1 + q.1) * w;
        }
        if a.abs() < 1e-12 { return Err(KernelError::Invalid("the profile encloses no area")) }
        Ok((profile, (cx / (3.0 * a), cy / (3.0 * a))))
    }

    /// Pipe as one undoable step: each tube is a body of its own and the curves stay.
    pub fn commit_pipe(&mut self, curves: &[CurveId], radius: f64, thickness: f64, sides: u32) -> Result<Vec<BodyId>, KernelError> {
        let tubes = self.preview_pipe(curves, radius, thickness, sides)?;
        self.checkpoint();
        Ok(tubes.into_iter().map(|t| self.add_unrecorded(t)).collect())
    }

    /// Pipe's booleans (Q union, W difference, Shift+E intersect): `target` with each tube in turn.
    pub fn pipe_into(&self, target: BodyId, tubes: &[K::Solid], op: BooleanOp) -> Result<Traced<K::Solid>, KernelError> {
        let mut cur: Option<Traced<K::Solid>> = None;
        for t in tubes {
            let base = match &cur { Some(c) => &c.solid, None => self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))? };
            let next = self.kernel.boolean(base, t, op)?;
            cur = Some(match cur { Some(prev) => Traced { solid: next.solid, history: chain(&prev.history, &next.history) }, None => next });
        }
        let t = cur.ok_or(KernelError::Invalid("select the curves to run pipes along"))?;
        if self.kernel.face_count(&t.solid) == 0 { return Err(KernelError::Invalid("the boolean leaves nothing")) }
        Ok(t)
    }

    /// Pipe with its options as one undoable step: new bodies, or `target` changed by the tubes
    /// (`keep_tools` also keeps each tube as a body). Returns the target first, then any new bodies.
    #[allow(clippy::too_many_arguments)]
    pub fn commit_pipe_with(&mut self, curves: &[GuideRef], radius: f64, thickness: f64, sides: u32, angle: f64, scale: f64, profile: Option<&GuideRef>, into: Option<(BodyId, BooleanOp)>, keep_tools: bool) -> Result<Vec<BodyId>, KernelError> {
        let tubes = self.preview_pipe_with(curves, radius, thickness, sides, angle, scale, profile)?;
        let Some((target, op)) = into else {
            self.checkpoint();
            return Ok(tubes.into_iter().map(|t| self.add_unrecorded(t)).collect());
        };
        let t = self.pipe_into(target, &tubes, op)?;
        self.checkpoint();
        self.replace_traced(target, t);
        let mut ids = vec![target];
        if keep_tools { ids.extend(tubes.into_iter().map(|t| self.add_unrecorded(t))); }
        Ok(ids)
    }

    /// Pipe's Shift+Q slice: `target` with the tubes cut away, and the pieces of it inside the
    /// tubes (one per tube that meets it).
    pub fn pipe_slice(&self, target: BodyId, tubes: &[K::Solid]) -> Result<(Traced<K::Solid>, Vec<K::Solid>), KernelError> {
        let cut = self.pipe_into(target, tubes, BooleanOp::Difference)?;
        let body = self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let mut pieces = vec![];
        for t in tubes {
            let p = self.kernel.boolean(body, t, BooleanOp::Intersection)?.solid;
            if self.kernel.face_count(&p) > 0 { pieces.push(p) }
        }
        if pieces.is_empty() { return Err(KernelError::Invalid("the pipe does not meet the body")) }
        Ok((cut, pieces))
    }

    /// Pipe sliced through `target` as one undoable step. Returns the target, the pieces, then any kept tubes.
    #[allow(clippy::too_many_arguments)]
    pub fn commit_pipe_slice(&mut self, curves: &[GuideRef], radius: f64, thickness: f64, sides: u32, angle: f64, scale: f64, profile: Option<&GuideRef>, target: BodyId, keep_tools: bool) -> Result<Vec<BodyId>, KernelError> {
        let tubes = self.preview_pipe_with(curves, radius, thickness, sides, angle, scale, profile)?;
        let (cut, pieces) = self.pipe_slice(target, &tubes)?;
        self.checkpoint();
        self.replace_traced(target, cut);
        let mut ids = vec![target];
        ids.extend(pieces.into_iter().map(|p| self.add_unrecorded(p)));
        if keep_tools { ids.extend(tubes.into_iter().map(|t| self.add_unrecorded(t))); }
        Ok(ids)
    }

    /// Plasticity's Patch, without changing the document: a sheet filling one closed loop of
    /// `curves` and body `edges`, each edge with its continuity with its body (0 none, 1 tangent,
    /// 2 curvature too). `tolerance` is how far the sheet may stray from the loop (mm; 0 keeps the
    /// kernel's own).
    pub fn preview_patch(&self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64) -> Result<K::Solid, KernelError> {
        self.preview_patch_guided(curves, edges, tolerance, &[])
    }

    /// Patch passing through the `guides` curves inside the loop (Plasticity's guide curves).
    pub fn preview_patch_guided(&self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64, guides: &[CurveId]) -> Result<K::Solid, KernelError> {
        if curves.is_empty() && edges.is_empty() { return Err(KernelError::Invalid("select a closed loop of curves or edges to patch")) }
        let paths: Vec<Path> = self.cutters(curves)?.into_iter().map(|(p, _)| p).collect();
        let mut bodies: Vec<(BodyId, Vec<(u32, u32)>)> = vec![];
        for &(b, e, t) in edges {
            match bodies.iter_mut().find(|(id, _)| *id == b) {
                Some((_, list)) => list.push((e, t)),
                None => bodies.push((b, vec![(e, t)])),
            }
        }
        let mut picked = vec![];
        for (b, list) in bodies {
            picked.push((self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?, list));
        }
        let guides: Vec<Path> = self.cutters(guides)?.into_iter().map(|(p, _)| p).collect();
        self.kernel.patch_guided(&paths, &picked, tolerance, &guides)
    }

    /// Patch with quality metrics: returns the sheet and G0/G1/G2 errors.
    /// G0Error: max distance from surface to boundary (mm).
    /// G1Error: max angular deviation from tangency along tangent edges (degrees).
    /// G2Error: max curvature deviation along tangent edges (1/mm).
    pub fn preview_patch_with_quality(&self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64, guides: &[CurveId]) -> Result<(K::Solid, f64, f64, f64), KernelError> {
        if curves.is_empty() && edges.is_empty() { return Err(KernelError::Invalid("select a closed loop of curves or edges to patch")) }
        let paths: Vec<Path> = self.cutters(curves)?.into_iter().map(|(p, _)| p).collect();
        let mut bodies: Vec<(BodyId, Vec<(u32, u32)>)> = vec![];
        for &(b, e, t) in edges {
            match bodies.iter_mut().find(|(id, _)| *id == b) {
                Some((_, list)) => list.push((e, t)),
                None => bodies.push((b, vec![(e, t)])),
            }
        }
        let mut picked = vec![];
        for (b, list) in bodies {
            picked.push((self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?, list));
        }
        let guides: Vec<Path> = self.cutters(guides)?.into_iter().map(|(p, _)| p).collect();
        self.kernel.patch_with_quality(&paths, &picked, tolerance, &guides)
    }

    /// Patch as one undoable step: the sheet becomes a body of its own, and the loop stays.
    pub fn commit_patch(&mut self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64) -> Result<BodyId, KernelError> {
        self.commit_patch_guided(curves, edges, tolerance, &[])
    }

    /// Patch through guide curves as one undoable step.
    pub fn commit_patch_guided(&mut self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64, guides: &[CurveId]) -> Result<BodyId, KernelError> {
        let sheet = self.preview_patch_guided(curves, edges, tolerance, guides)?;
        Ok(self.add(sheet))
    }

    /// Patch with quality metrics as one undoable step: returns the body ID and G0/G1/G2 errors.
    pub fn commit_patch_with_quality(&mut self, curves: &[CurveId], edges: &[(BodyId, u32, u32)], tolerance: f64, guides: &[CurveId]) -> Result<(BodyId, f64, f64, f64), KernelError> {
        let (sheet, g0, g1, g2) = self.preview_patch_with_quality(curves, edges, tolerance, guides)?;
        Ok((self.add(sheet), g0, g1, g2))
    }

    /// Plasticity's Loft of curves and edges, without changing the document: a sheet through the
    /// `curves` (drawn curves, or body edges given whole) in the order given, closing back on the
    /// first when `looped` (three curves or more).
    pub fn preview_loft_sheet(&self, curves: &[GuideRef], looped: bool, simplify: bool) -> Result<K::Solid, KernelError> {
        if curves.len() < 2 { return Err(KernelError::Invalid("select two curves or more, in order, to loft")) }
        if looped && curves.len() < 3 { return Err(KernelError::Invalid("a loop needs three curves or more")) }
        let paths = self.guide_paths(curves).map_err(|_| KernelError::Invalid("that curve no longer exists"))?;
        self.kernel.loft_sheet(&paths, looped, simplify)
    }

    /// Plasticity's Loft of faces, without changing the document: a solid between the faces
    /// (body, face number), in order.
    pub fn preview_loft_faces(&self, faces: &[(BodyId, u32)]) -> Result<K::Solid, KernelError> {
        if faces.len() < 2 { return Err(KernelError::Invalid("select two faces or more, in order, to loft")) }
        // Each face as a sheet of its own; a one-face body (a sheet) goes as it is.
        let mut own: Vec<Option<K::Solid>> = Vec::new();
        for &(b, f) in faces {
            let s = self.get(b).ok_or(KernelError::Invalid("that body no longer exists"))?;
            match self.kernel.unjoin(s, true) {
                Ok(mut all) if (f as usize) < all.len() => own.push(Some(all.swap_remove(f as usize))),
                Err(_) if f == 0 => own.push(None),
                _ => return Err(KernelError::Invalid("that face no longer exists")),
            }
        }
        let refs: Vec<&K::Solid> = own.iter().zip(faces).map(|(o, &(b, _))| o.as_ref().or_else(|| self.get(b)).unwrap()).collect();
        let solid = self.kernel.loft_faces(&refs)?;
        if !self.kernel.is_valid(&solid) || self.kernel.solid_count(&solid) == 0 {
            return Err(KernelError::Invalid("the loft between those faces crosses itself"));
        }
        Ok(solid)
    }

    /// Loft of curves along guides (Shift+click), without changing the document.
    pub fn preview_loft_sheet_guided(&self, curves: &[GuideRef], guides: &[GuideRef], simplify: bool, trim: [bool; 2]) -> Result<K::Solid, KernelError> {
        if guides.is_empty() { return self.preview_loft_sheet(curves, false, simplify) }
        if curves.len() < 2 { return Err(KernelError::Invalid("select two curves or more, in order, to loft")) }
        if guides.iter().any(|g| matches!(g, GuideRef::Drawn(id) if curves.iter().any(|c| matches!(c, GuideRef::Drawn(d) if d == id)))) {
            return Err(KernelError::Invalid("a curve can't be both a profile and a guide"));
        }
        let paths = self.guide_paths(curves).map_err(|_| KernelError::Invalid("that curve no longer exists"))?;
        let rails = self.guide_paths(guides).map_err(|_| KernelError::Invalid("that guide no longer exists"))?;
        self.kernel.loft_sheet_guided(&paths, &rails, simplify, trim)
    }

    /// Loft of curves along guides as one undoable step: the sheet as a new body.
    pub fn commit_loft_sheet_guided(&mut self, curves: &[GuideRef], guides: &[GuideRef], simplify: bool, trim: [bool; 2]) -> Result<BodyId, KernelError> {
        let sheet = self.preview_loft_sheet_guided(curves, guides, simplify, trim)?;
        Ok(self.add(sheet))
    }

    /// Loft of curves as one undoable step: the sheet as a new body.
    pub fn commit_loft_sheet(&mut self, curves: &[GuideRef], looped: bool, simplify: bool) -> Result<BodyId, KernelError> {
        let sheet = self.preview_loft_sheet(curves, looped, simplify)?;
        Ok(self.add(sheet))
    }

    /// Patch › Method, without changing the document: the `target` sheet trimmed by edges of one
    /// base sheet, to the hole they close round (`hole`) or where the base sheet ends.
    pub fn preview_patch_trim(&self, target: BodyId, edges: &[(BodyId, u32, u32)], hole: bool) -> Result<K::Solid, KernelError> {
        let base = edges.first().map(|e| e.0).ok_or(KernelError::Invalid("select the edges of the base sheet to trim to"))?;
        if edges.iter().any(|e| e.0 != base) { return Err(KernelError::Invalid("the edges to trim to must be on one sheet")) }
        if base == target { return Err(KernelError::Invalid("the target sheet must be another body than the edges'")) }
        let t = self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let b = self.get(base).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let list: Vec<u32> = edges.iter().map(|e| e.1).collect();
        self.kernel.patch_trim(t, b, &list, hole)
    }

    /// Patch › Method as one undoable step: the target sheet replaced by its trimmed self.
    pub fn commit_patch_trim(&mut self, target: BodyId, edges: &[(BodyId, u32, u32)], hole: bool) -> Result<BodyId, KernelError> {
        let s = self.preview_patch_trim(target, edges, hole)?;
        self.checkpoint();
        self.replace_traced(target, Traced { solid: s, history: History::default() });
        Ok(target)
    }

    /// Plasticity's Draft Face, without changing the document.
    /// `grow` is the manual's Grow, for an inner face drafted out past the body's outer wall beyond
    /// it: Moving takes the wall's own flat faces out as far, Fixed stops the face at the wall, None
    /// lets it carry on by itself.
    pub fn preview_draft(&self, body: BodyId, faces: &[u32], pull: DVec3, origin: DVec3, angle: f64, grow: Grow) -> Result<Traced<K::Solid>, KernelError> {
        self.preview_draft_about(body, faces, pull, origin, pull, angle, grow, &[])
    }

    /// Draft Face about a neutral plane square to `neutral` rather than the pull (Taper Method
    /// Surface: the plane of a second reference face), without changing the document.
    #[allow(clippy::too_many_arguments)]
    /// `each`, when not empty, gives every face its own neutral plane point and angle (Taper Methods
    /// Isocline and Normal), as [x, y, z, angle].
    pub fn preview_draft_about(&self, body: BodyId, faces: &[u32], pull: DVec3, origin: DVec3, neutral: DVec3, angle: f64, grow: Grow, each: &[[f64; 4]]) -> Result<Traced<K::Solid>, KernelError> {
        const TOL: f64 = 1e-6;
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        let mut out = self.kernel.draft_faces(s, faces, pull, origin, neutral, angle, each)?;
        if grow == Grow::None { return Ok(out) }
        let mesh = self.kernel.tessellate(s, 0.1)?;
        let reach = |positions: &[[f64; 3]], p: &crate::Plane| {
            positions.iter().map(|q| (DVec3::from(*q) - p.origin).dot(p.normal)).fold(0.0, f64::max)
        };
        let size = mesh.positions.iter().fold(0.0f64, |m, q| m.max(DVec3::from(*q).length())) * 4.0 + 1.0;
        for &f in faces {
            let Some(p) = mesh.face_planes.get(f as usize).copied().flatten() else { continue };
            // An outside face has nothing beyond it; an inner one has the body's outer wall there.
            let wall = reach(&mesh.positions, &p);
            if wall <= TOL { continue }
            let past = reach(&self.kernel.tessellate(&out.solid, 0.1)?.positions, &p) - wall;
            if past <= TOL { continue }
            let tool = match grow {
                Grow::Fixed => {
                    // Everything beyond the wall's plane goes: the drafted face stops at the wall.
                    let n = p.normal;
                    let x = if n.x.abs() < 0.9 { DVec3::X } else { DVec3::Y };
                    let x = (x - n * x.dot(n)).normalize();
                    let y = n.cross(x);
                    let at = p.origin + n * wall - x * size - y * size;
                    let beyond = crate::solids::primitive(&self.kernel, &Primitive::Box { frame: Frame::new(at, x, n), width: 2.0 * size, depth: 2.0 * size, height: size })?;
                    (beyond, BooleanOp::Difference)
                }
                _ => {
                    // The wall's flat faces facing the same way, pushed out as far as the face got.
                    let mut tool: Option<K::Solid> = None;
                    for (g, q) in mesh.face_planes.iter().enumerate() {
                        let Some(q) = q else { continue };
                        if q.normal.dot(p.normal) > 1.0 - 1e-9 && ((q.origin - p.origin).dot(p.normal) - wall).abs() < TOL * 10.0 {
                            let slab = self.kernel.extrude_face(s, g as u32, &crate::Extent::to(past))?;
                            tool = Some(match tool.take() { Some(t) => self.kernel.boolean(&t, &slab, BooleanOp::Union)?.solid, None => slab });
                        }
                    }
                    let Some(tool) = tool else { continue };
                    (tool, BooleanOp::Union)
                }
            };
            let next = self.kernel.boolean(&out.solid, &tool.0, tool.1)?;
            out = Traced { history: chain(&out.history, &next.history), solid: next.solid };
        }
        if !self.kernel.is_valid(&out.solid) || self.kernel.solid_count(&out.solid) != self.kernel.solid_count(s) {
            return Err(KernelError::Invalid("drafting that far breaks the body; try a smaller angle or Grow None"));
        }
        Ok(out)
    }

    /// Draft Face as one undoable step.
    pub fn commit_draft(&mut self, body: BodyId, faces: &[u32], pull: DVec3, origin: DVec3, angle: f64, grow: Grow) -> Result<BodyId, KernelError> {
        self.commit_draft_about(body, faces, pull, origin, pull, angle, grow, &[])
    }

    /// Draft Face about a neutral plane square to `neutral`, as one undoable step.
    #[allow(clippy::too_many_arguments)]
    pub fn commit_draft_about(&mut self, body: BodyId, faces: &[u32], pull: DVec3, origin: DVec3, neutral: DVec3, angle: f64, grow: Grow, each: &[[f64; 4]]) -> Result<BodyId, KernelError> {
        let traced = self.preview_draft_about(body, faces, pull, origin, neutral, angle, grow, each)?;
        self.checkpoint();
        self.replace_traced(body, traced);
        Ok(body)
    }

    /// Live Trim's remake, without changing the document: sheet `body` (one face) made whole again
    /// and cut where the cutters are now. The piece whose centre of area is nearest `keep_at` (where
    /// the kept piece was).
    pub fn preview_retrim(&self, body: BodyId, curves: &[CurveId], tools: &Tools, keep_at: DVec3) -> Result<Traced<K::Solid>, KernelError> {
        let s = self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?;
        if !self.kernel.is_sheet(s) || self.kernel.face_count(s) != 1 { return Err(KernelError::Invalid("a live trim holds a sheet of one face")) }
        let full = self.kernel.untrim_face(s, 0, false)?;
        let mut cutters = self.cutters(curves)?;
        cutters.extend(tools.shapes.iter().map(|c| (c.path(), c.frame().normal)));
        if let Some(d) = tools.dir {
            let d = DVec3::from(d).normalize_or_zero();
            if d != DVec3::ZERO { for c in &mut cutters { c.1 = d } }
        }
        let sheets = self.sheets(tools)?;
        if cutters.is_empty() && sheets.is_empty() && tools.bodies.is_empty() { return Err(KernelError::Invalid("select curves, faces or a plane to cut with")) }
        let extra = self.extra(&sheets, tools, body)?;
        let gone = KernelError::Invalid("the cutters no longer cross the sheet");
        let (piece, rest) = match self.kernel.cut(&full, &cutters, &extra, SHEET) {
            Ok(out) => out,
            Err(KernelError::NoOp) => return Err(gone),
            Err(e) => return Err(e),
        };
        if rest.is_empty() { return Err(gone) }
        // By centre of area: a trimmed face's bounding box is its whole surface's.
        let far = |s: &K::Solid| -> Result<f64, KernelError> {
            let t = self.kernel.tessellate(s, 0.1)?;
            let (mut sum, mut area) = (DVec3::ZERO, 0.0);
            for tri in t.indices.chunks_exact(3) {
                let [p, q, r] = [0, 1, 2].map(|i| DVec3::from(t.positions[tri[i] as usize]));
                let a = (q - p).cross(r - p).length();
                sum += (p + q + r) / 3.0 * a;
                area += a;
            }
            if area <= 0.0 { return Ok(f64::INFINITY) }
            Ok((sum / area).distance(keep_at))
        };
        let mut best = (far(&piece.solid)?, piece);
        for s in rest {
            let d = far(&s)?;
            if d < best.0 { best = (d, Traced { solid: s, history: History::default() }) }
        }
        Ok(best.1)
    }

    /// Live Trim as one undoable step: the sheet keeps its id.
    pub fn commit_retrim(&mut self, body: BodyId, curves: &[CurveId], tools: &Tools, keep_at: DVec3) -> Result<BodyId, KernelError> {
        let piece = self.preview_retrim(body, curves, tools, keep_at)?;
        self.checkpoint();
        self.replace_traced(body, piece);
        Ok(body)
    }

    /// Run a Cut as one undoable step: each body keeps its biggest piece; the others become new
    /// bodies. Returns every piece's id, the kept ones first for each body.
    pub fn commit_cut(&mut self, bodies: &[BodyId], curves: &[CurveId], tools: &Tools) -> Result<Vec<BodyId>, KernelError> {
        let all = self.preview_cut(bodies, curves, tools)?;
        self.checkpoint();
        let mut ids = Vec::new();
        for (id, piece, rest) in all {
            self.replace_traced(id, piece);
            ids.push(id);
            for s in rest { ids.push(self.add_unrecorded(s)); }
        }
        Ok(ids)
    }

    /// The copies Mirror or Array would make, per body in `bodies` order, without changing anything.
    fn copies(&self, bodies: &[BodyId], make: impl Fn(&K::Solid) -> Result<Vec<K::Solid>, KernelError>) -> Result<Vec<(BodyId, Vec<K::Solid>)>, KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select a solid first")) }
        bodies.iter().map(|&id| {
            let s = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            Ok((id, make(s)?))
        }).collect()
    }

    /// Each body with its copies fused in; refs trace back to the body.
    fn fused(&self, body: BodyId, copies: Vec<K::Solid>) -> Result<Traced<K::Solid>, KernelError> {
        let mut cur: Option<Traced<K::Solid>> = None;
        for c in copies {
            let base = match &cur { Some(t) => &t.solid, None => self.get(body).expect("checked by copies") };
            let next = self.kernel.boolean(base, &c, BooleanOp::Union)?;
            cur = Some(match cur { Some(prev) => Traced { solid: next.solid, history: chain(&prev.history, &next.history) }, None => next });
        }
        cur.ok_or(KernelError::NoOp)
    }

    /// Put copies in the document: fused into their bodies when `join`, else as new bodies. Returns
    /// the new bodies' ids, or the joined bodies' ids.
    fn place_copies(&mut self, all: Vec<(BodyId, Vec<K::Solid>)>, join: bool) -> Result<Vec<BodyId>, KernelError> {
        if join {
            let fused = all.into_iter().map(|(id, c)| Ok((id, self.fused(id, c)?))).collect::<Result<Vec<_>, KernelError>>()?;
            self.checkpoint();
            Ok(fused.into_iter().map(|(id, t)| { self.replace_traced(id, t); id }).collect())
        } else {
            self.checkpoint();
            Ok(all.into_iter().flat_map(|(_, c)| c).map(|s| self.add_unrecorded(s)).collect())
        }
    }

    /// Mirror's copies, one per body, for a preview.
    pub fn preview_mirror(&self, bodies: &[BodyId], origin: DVec3, normal: DVec3) -> Result<Vec<K::Solid>, KernelError> {
        Ok(self.copies(bodies, |s| Ok(vec![crate::solids::mirror(&self.kernel, s, origin, normal)?]))?.into_iter().flat_map(|(_, c)| c).collect())
    }

    /// Mirror bodies in a plane as one undoable step: as new bodies, or joined to the originals.
    pub fn commit_mirror(&mut self, bodies: &[BodyId], origin: DVec3, normal: DVec3, join: bool) -> Result<Vec<BodyId>, KernelError> {
        let all = self.copies(bodies, |s| Ok(vec![crate::solids::mirror(&self.kernel, s, origin, normal)?]))?;
        self.place_copies(all, join)
    }

    /// Mirror's "Cut down mirror plane": the body with everything on the `normal` side of the plane
    /// cut away (a half-space box taken off), traced back to the body.
    fn half_behind(&self, s: &K::Solid, origin: DVec3, normal: DVec3) -> Result<Traced<K::Solid>, KernelError> {
        if normal.length() < 1e-9 { return Err(KernelError::Invalid("the mirror plane has no direction")) }
        let (n, size) = (normal.normalize(), SHEET / 10.0);
        let slab = self.kernel.box_from_corners(DVec3::new(-size, -size, 0.0), DVec3::new(size, size, size));
        let z = DVec3::Z;
        let (axis, angle) = if n.dot(z) < -1.0 + 1e-12 { (DVec3::X, std::f64::consts::PI) } else { let a = z.cross(n); if a.length() < 1e-12 { (DVec3::Y, 0.0) } else { (a.normalize(), z.dot(n).clamp(-1.0, 1.0).acos()) } };
        let half = self.kernel.transform(&slab, &Motion { offset: origin, pivot: DVec3::ZERO, axis, angle, scale: 1.0 });
        let t = self.kernel.boolean(s, &half, BooleanOp::Difference)?;
        Ok(t)
    }

    /// Mirror with Cut: per body, its half behind the plane and that half mirrored.
    fn mirror_cut_parts(&self, bodies: &[BodyId], origin: DVec3, normal: DVec3) -> Result<Vec<(BodyId, Traced<K::Solid>, K::Solid)>, KernelError> {
        if bodies.is_empty() { return Err(KernelError::Invalid("select a solid first")) }
        bodies.iter().map(|&id| {
            let s = self.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let half = self.half_behind(s, origin, normal)?;
            let copy = crate::solids::mirror(&self.kernel, &half.solid, origin, normal)?;
            Ok((id, half, copy))
        }).collect()
    }

    /// Mirror with Cut, for a preview: each body's half and its mirror image.
    pub fn preview_mirror_cut(&self, bodies: &[BodyId], origin: DVec3, normal: DVec3) -> Result<Vec<K::Solid>, KernelError> {
        Ok(self.mirror_cut_parts(bodies, origin, normal)?.into_iter().flat_map(|(_, h, c)| [h.solid, c]).collect())
    }

    /// Mirror with Cut as one undoable step: each body cut down to its half behind the plane, then
    /// its mirror image added as a new body, or fused onto the half when `join`.
    pub fn commit_mirror_cut(&mut self, bodies: &[BodyId], origin: DVec3, normal: DVec3, join: bool) -> Result<Vec<BodyId>, KernelError> {
        let parts = self.mirror_cut_parts(bodies, origin, normal)?;
        let mut done = Vec::new();
        for (id, half, copy) in parts {
            if join {
                let fused = self.kernel.boolean(&half.solid, &copy, BooleanOp::Union)?;
                done.push((id, Traced { solid: fused.solid, history: chain(&half.history, &fused.history) }, None));
            } else { done.push((id, half, Some(copy))) }
        }
        self.checkpoint();
        let mut ids = Vec::new();
        for (id, t, copy) in done {
            self.replace_traced(id, t);
            ids.push(id);
            if let Some(c) = copy { ids.push(self.add_unrecorded(c)) }
        }
        Ok(ids)
    }

    /// An array's copies, for a preview.
    pub fn preview_array(&self, bodies: &[BodyId], spec: &ArraySpec) -> Result<Vec<K::Solid>, KernelError> {
        let motions = spec.motions()?;
        Ok(self.copies(bodies, |s| Ok(motions.iter().map(|m| self.kernel.transform(s, m)).collect()))?.into_iter().flat_map(|(_, c)| c).collect())
    }

    /// Rectangular or Radial Array as one undoable step: copies as new bodies, or joined.
    pub fn commit_array(&mut self, bodies: &[BodyId], spec: &ArraySpec, join: bool) -> Result<Vec<BodyId>, KernelError> {
        let motions = spec.motions()?;
        let all = self.copies(bodies, |s| Ok(motions.iter().map(|m| self.kernel.transform(s, m)).collect()))?;
        self.place_copies(all, join)
    }

    /// Per face of a body, the surface it lies on (Dimension's sizes).
    /// Toggle Points: each face's control points, as rows.
    pub fn face_poles(&self, body: BodyId) -> Result<Vec<Vec<Vec<DVec3>>>, KernelError> {
        Ok(self.kernel.face_poles(self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?))
    }

    pub fn face_surfaces(&self, body: BodyId) -> Result<Vec<crate::FaceSurface>, KernelError> {
        Ok(self.kernel.face_surfaces(self.get(body).ok_or(KernelError::Invalid("that body no longer exists"))?))
    }

    /// Plasticity's Place: the bodies copied by `motion`, and with a target combined with it by
    /// `operation` one copy at a time. Nothing changes.
    pub fn preview_place(&self, bodies: &[BodyId], motion: &Motion, target: Option<BodyId>, operation: Operation) -> Result<Placed<K::Solid>, KernelError> {
        crate::solids::check_motion(motion)?;
        let copies: Vec<K::Solid> = self.copies(bodies, |s| Ok(vec![self.kernel.transform(s, motion)]))?.into_iter().flat_map(|(_, c)| c).collect();
        if target.is_some_and(|t| bodies.contains(&t)) && operation != Operation::NewBody && operation != Operation::Auto {
            return Err(KernelError::Invalid("place the copies on another body to combine with it"))
        }
        self.placed(copies, target, operation)
    }

    /// Copies already moved into place, combined with `target` by `operation` one at a time.
    fn placed(&self, copies: Vec<K::Solid>, target: Option<BodyId>, operation: Operation) -> Result<Placed<K::Solid>, KernelError> {
        let Some(target) = target.filter(|_| operation != Operation::NewBody && operation != Operation::Auto) else {
            return Ok(Placed { copies, result: None, pieces: vec![], loose: vec![] });
        };
        let mut cur: Option<Traced<K::Solid>> = None;
        let (mut pieces, mut loose) = (vec![], vec![]);
        for c in &copies {
            let base = match &cur { Some(t) => &t.solid, None => self.get(target).ok_or(KernelError::Invalid("that body no longer exists"))? };
            let step = match crate::extrude::combine(&self.kernel, Some(base), self.kernel.transform(c, &Motion::translation(DVec3::ZERO)), operation, true, "the copy does not meet the body")? {
                ExtrudeResult::New(s) => { loose.push(s); continue }
                ExtrudeResult::Replace { solid, history, .. } => Traced { solid, history },
                ExtrudeResult::Slice { solid, history, piece } => { pieces.push(piece); Traced { solid, history } }
            };
            cur = Some(match cur { Some(prev) => Traced { solid: step.solid, history: chain(&prev.history, &step.history) }, None => step });
        }
        Ok(Placed { copies, result: cur, pieces, loose })
    }

    /// Place as one undoable step. Returns the bodies made, the target first when it changed.
    pub fn commit_place(&mut self, bodies: &[BodyId], motion: &Motion, target: Option<BodyId>, operation: Operation) -> Result<Vec<BodyId>, KernelError> {
        let p = self.preview_place(bodies, motion, target, operation)?;
        Ok(self.commit_placed(p, target))
    }

    /// Plasticity's Copy with Placement: the bodies kept to paste later, here or in another file
    /// opened after. Nothing in the document changes. Returns how many were copied.
    pub fn copy_bodies(&mut self, bodies: &[BodyId]) -> Result<usize, KernelError> {
        let copied = self.copies(bodies, |s| Ok(vec![self.kernel.transform(s, &Motion::translation(DVec3::ZERO))]))?.into_iter().flat_map(|(_, c)| c).collect::<Vec<_>>();
        self.clipboard = copied;
        Ok(self.clipboard.len())
    }

    /// How many bodies Paste with Placement has to paste.
    pub fn clipboard_len(&self) -> usize { self.clipboard.len() }

    /// The copied bodies written to `dir` as `clipboard-0.step`, `clipboard-1.step` and so on, so
    /// another window can paste them (Plasticity pastes across files). Returns how many.
    pub fn write_clipboard(&self, dir: &std::path::Path) -> Result<usize, KernelError> {
        std::fs::create_dir_all(dir).map_err(|_| KernelError::Invalid("the clipboard folder could not be made"))?;
        for (i, s) in self.clipboard.iter().enumerate() {
            self.kernel.write_step(s, &dir.join(format!("clipboard-{i}.step")))?;
        }
        Ok(self.clipboard.len())
    }

    /// The `count` bodies another window wrote with write_clipboard, as the bodies to paste.
    pub fn read_clipboard(&mut self, dir: &std::path::Path, count: usize) -> Result<usize, KernelError> {
        let read = (0..count).map(|i| self.kernel.read_step(&dir.join(format!("clipboard-{i}.step")))).collect::<Result<Vec<_>, _>>()?;
        self.clipboard = read;
        Ok(self.clipboard.len())
    }

    /// Paste with Placement: the copied bodies moved by `motion`, and combined with `target` as Place
    /// does. Nothing changes.
    pub fn preview_paste(&self, motion: &Motion, target: Option<BodyId>, operation: Operation) -> Result<Placed<K::Solid>, KernelError> {
        crate::solids::check_motion(motion)?;
        if self.clipboard.is_empty() { return Err(KernelError::Invalid("nothing is copied; select solids and copy them with Ctrl+Shift+C")) }
        self.placed(self.clipboard.iter().map(|s| self.kernel.transform(s, motion)).collect(), target, operation)
    }

    /// Paste with Placement as one undoable step. Returns the bodies made, the target first when it changed.
    pub fn commit_paste(&mut self, motion: &Motion, target: Option<BodyId>, operation: Operation) -> Result<Vec<BodyId>, KernelError> {
        let p = self.preview_paste(motion, target, operation)?;
        Ok(self.commit_placed(p, target))
    }

    fn commit_placed(&mut self, p: Placed<K::Solid>, target: Option<BodyId>) -> Vec<BodyId> {
        self.checkpoint();
        let mut ids = vec![];
        match p.result {
            Some(t) => { let id = target.expect("a result has a target"); self.replace_traced(id, t); ids.push(id); }
            // Combining keeps only what the booleans made; a missed Union's copies come back as loose.
            None if p.pieces.is_empty() && p.loose.is_empty() => ids.extend(p.copies.into_iter().map(|s| self.add_unrecorded(s))),
            None => {}
        }
        ids.extend(p.pieces.into_iter().chain(p.loose).map(|s| self.add_unrecorded(s)));
        ids
    }

    /// Extrude a closed curve's region (Plasticity's Extrude on a region).
    pub fn region_params(&self, curve: CurveId, distance: f64, operation: crate::Operation) -> Result<ExtrudeParams, KernelError> {
        let c = self.curve(curve).ok_or(KernelError::Invalid("that curve no longer exists"))?;
        let profile = c.profile().ok_or(KernelError::Invalid("only a closed curve has a region to extrude"))?;
        Ok(ExtrudeParams { profile, frame: c.frame(), distance, back: 0.0, angle: 0.0, thickness: 0.0, outer: 0.0, operation, face: None, direction: None, more_faces: vec![], individual: false, more_regions: vec![] })
    }

    /// Extrude several closed curves' regions at once, `holes` cut from the rest.
    pub fn regions_params(&self, first: CurveId, more: &[CurveId], holes: &[CurveId], distance: f64, operation: crate::Operation) -> Result<ExtrudeParams, KernelError> {
        let mut p = self.region_params(first, distance, operation)?;
        for &id in more.iter().chain(holes).filter(|&&id| id != first) {
            let c = self.curve(id).ok_or(KernelError::Invalid("that curve no longer exists"))?;
            let profile = c.profile().ok_or(KernelError::Invalid("only a closed curve has a region to extrude"))?;
            p.more_regions.push((profile, c.frame(), holes.contains(&id)));
        }
        Ok(p)
    }

    pub fn undo(&mut self) -> bool {
        let Some(prev) = self.undo.pop() else { return false };
        self.redo.push(std::mem::replace(&mut self.state, prev));
        self.revision += 1;
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(next) = self.redo.pop() else { return false };
        self.undo.push(std::mem::replace(&mut self.state, next));
        self.revision += 1;
        true
    }
}

/// Place's outcome: the copies, and with a target the body after them (Slice's pieces and copies a
/// Union missed become new bodies).
pub struct Placed<S> {
    pub copies: Vec<S>,
    pub result: Option<Traced<S>>,
    pub pieces: Vec<S>,
    pub loose: Vec<S>,
}

/// The history of doing `a` then `b`: input-0 pairs composed through the intermediate shape.
fn chain(a: &History, b: &History) -> History {
    let compose = |x: &[(u32, u32)], y: &[(u32, u32)]| {
        let mut out: Vec<(u32, u32)> = x.iter().flat_map(|&(f, m)| y.iter().filter(move |&&(m2, _)| m2 == m).map(move |&(_, t)| (f, t))).collect();
        out.sort_unstable();
        out.dedup();
        out
    };
    History { faces: [compose(&a.faces[0], &b.faces[0]), vec![]], edges: [compose(&a.edges[0], &b.edges[0]), vec![]], generated_faces: vec![] }
}

/// How far cutting sheets reach each way: 100 m, past any body the document is likely to hold.
const SHEET: f64 = 1e5;

/// Imprint Curve Body's options. `dir` is the Vector method's direction (each curve's own normal
/// without it, the Normal method); `both` sweeps both ways; `hide` keeps to faces seen along the
/// direction from the curve; `complete` carries open curves on past their ends (Completion Edge),
/// and `connect` only until they meet each other (Completion Boundary, inferred).
#[derive(Default, Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Projection {
    #[serde(default)]
    pub dir: Option<[f64; 3]>,
    #[serde(default)]
    pub both: bool,
    #[serde(default)]
    pub hide: bool,
    #[serde(default)]
    pub complete: bool,
    #[serde(default)]
    pub connect: bool,
}

impl Projection {
    /// The kernel's completion: 0 None, 1 Edge, 2 Boundary.
    pub fn completion(&self) -> i32 {
        if self.connect { 2 } else if self.complete { 1 } else { 0 }
    }
}

/// Cut and Imprint's tools beside curves: faces (grown past their body), a plane, whole bodies.
#[derive(Default, Clone, Debug, Serialize, Deserialize)]
pub struct Tools {
    #[serde(default)]
    pub faces: Vec<ToolFace>,
    #[serde(default)]
    pub plane: Option<ToolPlane>,
    #[serde(default)]
    pub bodies: Vec<BodyId>,
    /// Curves that aren't in the document (Offset Edge's offsets), used by Imprint like its curves.
    #[serde(default)]
    pub shapes: Vec<Curve>,
    /// Cut's Screen Space: the curves swept along this direction (the view's) instead of their normals.
    #[serde(default)]
    pub dir: Option<[f64; 3]>,
    /// Imprint Body Body's Complete Edge: sheet `bodies` carried on through the target first
    /// (see `completed`).
    #[serde(default)]
    pub complete: bool,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct ToolFace {
    pub body: BodyId,
    pub face: u32,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct ToolPlane {
    pub origin: [f64; 3],
    pub normal: [f64; 3],
}

/// One object from the Blender bridge's Outbox (see `Document::commit_incoming`): B-spline patches
/// (`data` and `more`) or, with `mesh`, a plain mesh; `replace` is the body it was uploaded as before.
#[derive(Clone, Debug, Default)]
pub struct Incoming {
    pub data: Vec<f64>,
    pub more: Vec<Vec<f64>>,
    pub mesh: Option<Vec<f64>>,
    pub replace: Option<BodyId>,
}
