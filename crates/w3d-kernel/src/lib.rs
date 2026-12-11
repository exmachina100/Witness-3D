//! Witness 3D modeling core.
//!
//! Plasticity splits a modeler into commands, factories and a geometry kernel (C3D, linked as a
//! native addon in nkallen/plasticity `src/kernel/kernel.ts:1`). This crate keeps that split, in
//! Rust: [`Kernel`] is the only place geometry is computed, so OpenCascade today ([`occt::Occt`])
//! can be swapped for a pure-Rust kernel later without touching the tools built on top.

use glam::DVec3;

pub mod blend;
pub mod document;
pub mod engine;
pub mod extrude;
pub mod file;
pub mod form;
pub mod solids;
#[cfg(feature = "occt")]
pub mod occt;

pub use blend::{blend, fillet_shell, Blend, BlendParams, FilletShellParams, FilletShape, VariablePoint};
pub use document::{Ref, Refs};
pub use extrude::{extrude, ExtrudeParams, ExtrudeResult, Operation};
pub use form::{form, match_faces_grow, offset_faces, offset_faces_grow, FormKind, FormParams, Grow};

/// Deform's options, in the target face's U, V and N: scale about the middle of what is deformed,
/// offset (U and V in mm along the target face, N in mm off it), the flips, and whether fillets are
/// taken off before the warp and made again after it at their radius (Reblend).
#[derive(Clone, Debug, PartialEq)]
pub struct DeformOptions {
    pub scale: [f64; 3],
    pub offset: [f64; 3],
    pub mirror: bool,
    pub swap: bool,
    pub normal: bool,
    pub reblend: bool,
    /// Deform along curves instead of faces: a reference curve then a target curve, each packed as
    /// the point count, 1 if closed, its plane's normal, then its points (frameData in
    /// web/src/deform.js). Empty for faces.
    pub along: Vec<f64>,
}

impl Default for DeformOptions {
    fn default() -> Self {
        DeformOptions { scale: [1.0; 3], offset: [0.0; 3], mirror: false, swap: false, normal: false, reblend: false, along: Vec::new() }
    }
}
pub use solids::{ArraySpec, Primitive};
pub use document::{Curve, CurveId, CurveShape, GuideRef, Incoming};
pub mod join;

/// A closed 2D profile, drawn in a sketch plane.
#[derive(Clone, Debug, PartialEq)]
pub enum Profile {
    /// Corner points in plane coordinates, in order; the last connects back to the first.
    Polygon(Vec<(f64, f64)>),
    /// An exact circle around (x, y).
    Circle { center: (f64, f64), radius: f64 },
    /// A smooth closed curve through the points, in order (Plasticity's Spline Curve, closed).
    Spline(Vec<(f64, f64)>),
    /// An ellipse around `center` with radius `|major|` along `major` and `minor` across it.
    Ellipse { center: (f64, f64), major: (f64, f64), minor: f64 },
    /// Pieces joined end to end into a loop (Plasticity's Join Curves).
    Contour(Vec<Segment>),
    /// A closed control-point curve (Plasticity's Control Point Curve).
    Cv(Vec<(f64, f64)>),
    /// A closed NURBS curve, its first and last poles the same (a projected loop lying flat).
    Nurbs { degree: usize, poles: Vec<(f64, f64)>, weights: Vec<f64>, knots: Vec<f64> },
}

/// One open piece of a [`Profile::Contour`], in plane coordinates.
#[derive(Clone, Debug, PartialEq)]
pub enum Segment {
    /// Straight lines through the points.
    Line(Vec<(f64, f64)>),
    /// A circular arc from the first point through the second to the third.
    Arc((f64, f64), (f64, f64), (f64, f64)),
    /// A smooth curve through the points.
    Spline(Vec<(f64, f64)>),
}

impl Profile {
    pub fn rectangle(width: f64, height: f64) -> Self {
        let (w, h) = (width / 2.0, height / 2.0);
        Profile::Polygon(vec![(-w, -h), (w, -h), (w, h), (-w, h)])
    }
}

/// A path to sweep along, in model coordinates.
#[derive(Clone, Debug, PartialEq)]
pub enum Path {
    Polyline { points: Vec<DVec3>, closed: bool },
    Circle { center: DVec3, normal: DVec3, radius: f64 },
    /// A smooth curve through the points.
    Spline { points: Vec<DVec3>, closed: bool },
    /// A circular arc from `start` through `mid` to `end`.
    Arc { start: DVec3, mid: DVec3, end: DVec3 },
    /// An ellipse with radius `|major|` along `major` and `minor` across it.
    Ellipse { center: DVec3, normal: DVec3, major: DVec3, minor: f64 },
    /// Open pieces joined end to end.
    Contour(Vec<Path>),
    /// A helix up `axis` from `origin`, starting towards `x`: `turns` turns of `radius` over
    /// `length`, anticlockwise about the axis unless `left`.
    Spiral { origin: DVec3, axis: DVec3, x: DVec3, radius: f64, length: f64, turns: f64, left: bool },
    /// A control-point curve: a uniform B-spline shaped by these points, clamped to its ends when open.
    Cv { points: Vec<DVec3>, closed: bool },
    /// A NURBS curve: `poles.len() + degree + 1` knots, repeated as often as they occur, and a
    /// weight per pole. What Project makes.
    Nurbs { degree: usize, poles: Vec<DVec3>, weights: Vec<f64>, knots: Vec<f64> },
}

/// How far and in what form an extrude goes (Plasticity's Extrude options).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Extent {
    /// Along the normal; negative goes backwards.
    pub distance: f64,
    /// The other way as well, at least zero (S locks it to `distance`).
    pub back: f64,
    /// Radians the sides lean in going away from the profile (A); negative leans out.
    pub angle: f64,
    /// Walls this thick inside the outline instead of a filled solid (Shift+T); zero for solid.
    pub thickness: f64,
    /// Plasticity's second Thickness: the walls also reach this far outside the outline.
    pub outer: f64,
}

impl Extent {
    pub fn to(distance: f64) -> Self { Extent { distance, back: 0.0, angle: 0.0, thickness: 0.0, outer: 0.0 } }
    pub fn is_plain(&self) -> bool { self.back.abs() < 1e-12 && self.angle.abs() < 1e-12 && self.thickness.abs() < 1e-12 && self.outer.abs() < 1e-12 }
}

/// A sketch plane: origin, in-plane x axis, and normal (the extrude direction).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    pub origin: DVec3,
    pub x: DVec3,
    pub normal: DVec3,
}

impl Frame {
    pub fn new(origin: DVec3, x: DVec3, normal: DVec3) -> Self {
        let normal = normal.normalize();
        let x = (x - normal * x.dot(normal)).normalize();
        Frame { origin, x, normal }
    }
    pub fn y(&self) -> DVec3 { self.normal.cross(self.x) }
    pub fn point(&self, (u, v): (f64, f64)) -> DVec3 { self.origin + self.x * u + self.y() * v }
}

/// A triangle mesh for display, plus the solid's true edges as polylines.
#[derive(Clone, Debug, Default)]
pub struct Tessellation {
    pub positions: Vec<[f64; 3]>,
    pub indices: Vec<u32>,
    /// For each triangle, the index of the B-rep face it belongs to, so a click picks a face.
    pub face_ids: Vec<u32>,
    /// For each face, its plane when it is flat: the faces a sketch can be drawn on.
    pub face_planes: Vec<Option<Plane>>,
    /// The true edges as polylines. The index is the edge's number: what a click on an edge
    /// selects and what [`Kernel::blend`] takes.
    pub edges: Vec<Vec<[f64; 3]>>,
    /// The surface's unit normal at each position, pointing out of the solid (empty when the
    /// kernel gives none): what a mesh needs to shade curved faces smoothly elsewhere (Blender).
    pub normals: Vec<[f64; 3]>,
}

/// One tooth of a curvature comb: where it stands, which way it points (away from the centre of
/// the bend; zero where the curve is straight) and the curvature there (1 / radius).
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct CombTooth {
    pub at: [f64; 3],
    pub dir: [f64; 3],
    pub k: f64,
}

/// One line of a hidden-line drawing, in the drawing's own x, y (model units).
#[derive(Debug, Clone, PartialEq)]
pub struct DrawnLine {
    /// Behind a face from the view; drawn dashed.
    pub hidden: bool,
    pub points: Vec<[f64; 2]>,
}

/// What a face lies on, for Dimension. `outward` is false for a hole (a cylinder or sphere whose
/// outward normal points to its axis or centre).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FaceSurface {
    Other,
    Plane { origin: DVec3, normal: DVec3 },
    Cylinder { origin: DVec3, axis: DVec3, radius: f64, outward: bool },
    Sphere { centre: DVec3, radius: f64, outward: bool },
    /// A free-form face bent to one radius across it throughout (a round the kernel made as a
    /// spline): its largest curvature is 1 / `radius` everywhere.
    Round { radius: f64 },
}

/// A point on a flat face and its outward normal.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plane {
    pub origin: DVec3,
    pub normal: DVec3,
}

impl Tessellation {
    /// Enclosed volume by the divergence theorem; exact for planar solids, close for curved ones.
    pub fn volume(&self) -> f64 {
        self.indices.chunks_exact(3).map(|t| {
            let [a, b, c] = [t[0], t[1], t[2]].map(|i| DVec3::from_array(self.positions[i as usize]));
            a.dot(b.cross(c)) / 6.0
        }).sum()
    }
}

#[derive(Debug, thiserror::Error)]
pub enum KernelError {
    #[error("operation has no effect")]
    NoOp,
    #[error("invalid input: {0}")]
    Invalid(&'static str),
    #[error("kernel failure: {0}")]
    Failed(String),
    /// A fillet or chamfer the kernel could not build, with the edges it names (maybe none).
    #[error("{reason}")]
    Blend { edges: Vec<u32>, reason: String },
    #[error("{0}")]
    File(String),
    /// The kernel could not build the shape, in a sentence for the user.
    #[error("{0}")]
    Refused(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BooleanOp { Union, Difference, Intersection }

/// Plasticity's Boolean Target Material and Tool Material: how a body takes part. Empty is a
/// solid's skin alone; Inside a sheet as solid behind its faces; Outside the space in front of a
/// sheet's faces, or outside a solid.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Material { #[default] Default, Empty, Inside, Outside }

/// The target's and the tools' materials for a boolean.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Materials { pub target: Material, pub tool: Material }

/// Where an operation's result faces and edges came from, by number (see [`Tessellation`]).
/// `faces[k]` and `edges[k]` hold (number in input k, number in the result) pairs: input 0 is the
/// body being changed, input 1 the tool of a boolean. A split source appears once per piece.
/// `generated_faces` holds (input edge, result face) for faces grown from an edge, like a round.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct History {
    pub faces: [Vec<(u32, u32)>; 2],
    pub edges: [Vec<(u32, u32)>; 2],
    pub generated_faces: Vec<(u32, u32)>,
}

/// A solid together with the [`History`] of the operation that made it.
#[derive(Clone, Debug)]
pub struct Traced<S> {
    pub solid: S,
    pub history: History,
}

/// A similarity motion about `pivot`: scale by `scale`, rotate by `angle` radians about `axis`,
/// then move by `offset`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Motion {
    pub offset: DVec3,
    pub pivot: DVec3,
    pub axis: DVec3,
    pub angle: f64,
    pub scale: f64,
}

impl Motion {
    pub fn translation(offset: DVec3) -> Self { Motion { offset, pivot: DVec3::ZERO, axis: DVec3::Y, angle: 0.0, scale: 1.0 } }
    pub fn rotation(pivot: DVec3, axis: DVec3, angle: f64) -> Self { Motion { offset: DVec3::ZERO, pivot, axis, angle, scale: 1.0 } }
    pub fn scaling(pivot: DVec3, scale: f64) -> Self { Motion { offset: DVec3::ZERO, pivot, axis: DVec3::Y, angle: 0.0, scale } }
    pub fn is_identity(&self) -> bool {
        self.offset.length() < 1e-12 && self.angle.abs() < 1e-12 && (self.scale - 1.0).abs() < 1e-12
    }
    /// Where the motion takes point `p`.
    pub fn apply(&self, p: DVec3) -> DVec3 {
        let mut q = (p - self.pivot) * self.scale;
        if self.angle != 0.0 { q = glam::DQuat::from_axis_angle(self.axis.normalize(), self.angle) * q }
        q + self.pivot + self.offset
    }
}

/// Rebuild Face's settings (Plasticity's Command Dialog): Explicit control fits `degree` and `spans`;
/// Tolerance fits degree 3 with as few spans as keep the face within `tolerance` mm.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct FaceRebuild {
    pub explicit: bool,
    /// U and V degree.
    pub degree: [u32; 2],
    /// U and V spans (knot intervals).
    pub spans: [u32; 2],
    pub tolerance: f64,
    /// How far (mm) the rebuilt surface carries on past both sides in U and in V.
    pub extend: [f64; 2],
    /// Fit over the face's own extent rather than its whole underlying surface.
    pub shrink: bool,
}

impl Default for FaceRebuild {
    fn default() -> Self {
        FaceRebuild { explicit: false, degree: [3, 3], spans: [4, 4], tolerance: 0.01, extend: [0.0, 0.0], shrink: true }
    }
}

/// What Rebuild Face made of one face: its new surface's degree and pole counts (U, V) and the
/// furthest it strays from the old surface over the face, in mm.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct RebuiltFace {
    pub face: u32,
    pub degree: [u32; 2],
    pub poles: [u32; 2],
    pub deviation: f64,
}

/// How Extend Sheet's Limit meets its target body (Plasticity's Limit options).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SheetLimit {
    /// Stop where the sheet first meets the body.
    #[default]
    Minimal,
    /// On through a solid body, stopping where the sheet comes out of its far side.
    Outside,
    /// Past where the sheet leaves a solid body from inside, stopping where it next meets the body
    /// from outside (inferred from the manual: "the inside intersection will be ignored").
    Inside,
}

/// The shape of Extend Sheet's extension (Plasticity's Shape option, Tab cycling them).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SheetExtension {
    /// Straight on from the edge, keeping its tangent (C1).
    Linear,
    /// On with the surface's curvature (C2).
    #[default]
    Natural,
    /// A face of its own leaving with the surface's tangent and curvature (G2), the curvature fading
    /// out by its far end.
    Soft,
    /// The strip of the surface just inside the edge, turned through it: tangent carries on (G1),
    /// curvature mirrors.
    Reflective,
}

/// PolySplines: SubD cage to NURBS via OpenSubdiv (Catmull-Clark)
/// A subdivision surface control cage: vertices and faces (each a list of vertex indices).
#[derive(Clone, Debug, PartialEq)]
pub struct SubdCage {
    pub vertices: Vec<DVec3>,
    pub faces: Vec<Vec<usize>>,
    /// Vertex crease weights (0 = smooth, >0 = sharp). Length = vertices.len().
    pub creases: Option<Vec<f32>>,
    /// Edge crease weights. Each is ((v1, v2), weight).
    pub edge_creases: Option<Vec<((usize, usize), f32)>>,
    /// UV coordinates for each vertex (optional). Length = vertices.len().
    /// Used for UV interpolation through the subdivision hierarchy.
    pub uvs: Option<Vec<[f64; 2]>>,
}

/// Subdivision surface evaluation options.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SubdivOptions {
    /// Subdivision level (0 = cage, 1 = one level of Catmull-Clark, etc.)
    pub level: u32,
    /// Whether to use limit surface evaluation (true) or explicit refinement (false).
    pub limit_surface: bool,
    /// Maximum number of vertices in the output (safety limit).
    pub max_vertices: usize,
}

impl Default for SubdivOptions {
    fn default() -> Self {
        SubdivOptions { level: 3, limit_surface: true, max_vertices: 100_000 }
    }
}

/// Result of subdividing a cage: the refined mesh and its B-spline patches.
#[derive(Clone, Debug)]
pub struct SubdivResult<S> {
    /// The evaluated limit surface mesh (vertices, faces).
    pub mesh: (Vec<DVec3>, Vec<Vec<usize>>),
    /// Bicubic B-spline patches (u-degree, v-degree, u-knots, v-knots, control points).
    pub patches: Vec<BsplinePatch>,
    /// The solid made from the patches (if the cage was closed).
    pub solid: Option<S>,
}

/// A bicubic B-spline patch from the limit surface.
#[derive(Clone, Debug, PartialEq)]
pub struct BsplinePatch {
    pub degree_u: usize,
    pub degree_v: usize,
    pub knots_u: Vec<f64>,
    pub knots_v: Vec<f64>,
    /// Poles as [v][u] (row-major in v).
    pub poles: Vec<Vec<DVec3>>,
    /// UV coordinates for each pole [v][u] - maps the patch's local [0,1]x[0,1] to global UV space.
    /// If None, the patch uses its local [0,1]x[0,1] parameterization.
    pub pole_uvs: Option<Vec<Vec<[f64; 2]>>>,
}

/// Everything a modeling tool may ask of geometry. One implementation per kernel.
pub trait Kernel {
    type Solid;

    fn box_from_corners(&self, a: DVec3, b: DVec3) -> Self::Solid;
    /// Sweep `profile` along the frame normal as `extent` says (a negative distance goes backwards).
    fn extrude(&self, profile: &Profile, frame: &Frame, extent: &Extent) -> Result<Self::Solid, KernelError>;
    /// Sweep the numbered face of `s` along its outward normal as `extent` says (negative goes in).
    fn extrude_face(&self, s: &Self::Solid, face: u32, extent: &Extent) -> Result<Self::Solid, KernelError>;
    /// The boolean result, with coplanar faces merged, and where its faces and edges came from.
    /// `profile` extruded along the unit `dir` instead of its plane's normal (Plasticity's Freestyle).
    fn extrude_along(&self, _profile: &Profile, _frame: &Frame, _dir: DVec3, _extent: &Extent) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot extrude along a free direction"))
    }
    /// The numbered face extruded along the unit `dir`.
    fn extrude_face_along(&self, _s: &Self::Solid, _face: u32, _dir: DVec3, _extent: &Extent) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot extrude along a free direction"))
    }
    /// The outward normal at the middle of the numbered face.
    fn face_normal(&self, _s: &Self::Solid, _face: u32) -> Option<DVec3> { None }
    fn boolean(&self, a: &Self::Solid, b: &Self::Solid, op: BooleanOp) -> Result<Traced<Self::Solid>, KernelError>;
    /// Whether the shape is a sheet: faces that enclose no solid, as Patch makes.
    fn is_sheet(&self, _s: &Self::Solid) -> bool { false }
    /// Number of disconnected solids in the shape.
    fn solid_count(&self, s: &Self::Solid) -> usize;
    fn face_count(&self, s: &Self::Solid) -> usize;
    fn edge_count(&self, s: &Self::Solid) -> usize;
    /// Round or bevel the numbered edges (see [`Tessellation::edges`]) by `size`. A chamfer's
    /// `angle` (radians) is measured from each edge's first face; π/4 gives equal distances.
    /// `variable` gives a fillet's radius at points along its edges (see [`blend::VariablePoint`]).
    fn blend(&self, s: &Self::Solid, edges: &[u32], size: f64, kind: Blend, angle: f64, variable: &[blend::VariablePoint]) -> Result<Traced<Self::Solid>, KernelError>;
    /// Like [`blend`] but with Y-blend corner patch fallback: when standard fillet fails at vertices
    /// where 3+ filleted edges meet, creates corner patches to blend them together.
    fn blend_with_yblend(&self, s: &Self::Solid, edges: &[u32], size: f64, kind: Blend, angle: f64, variable: &[blend::VariablePoint]) -> Result<Traced<Self::Solid>, KernelError> {
        self.blend(s, edges, size, kind, angle, variable)
    }
    /// Fillet Shell: hollow the body and fillet both outer and inner edges (Plasticity's Fillet Shell).
    /// `open_faces` are the faces to leave open for the shell operation.
    /// `outer_edges` are the edges to fillet on the outer surface.
    /// `inner_edges` are the edges to fillet on the inner surface (after shelling).
    /// `thickness` is the wall thickness for the shell.
    fn fillet_shell(&self, _s: &Self::Solid, _open_faces: &[u32], _outer_edges: &[u32], _inner_edges: &[u32], _thickness: f64, _radius: f64, _outer_variable: &[blend::VariablePoint], _inner_variable: &[blend::VariablePoint], _shape: blend::FilletShape) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot fillet shell"))
    }
    /// The solid moved rigidly. Faces and edges keep their numbers.
    fn transform(&self, s: &Self::Solid, m: &Motion) -> Self::Solid;
    /// `profile` turned `angle` radians about the axis through `axis_point` along `axis_dir`; with a
    /// `thickness`, only walls that thick inside its outline.
    fn revolve(&self, _profile: &Profile, _frame: &Frame, _axis_point: DVec3, _axis_dir: DVec3, _angle: f64, _thickness: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot revolve"))
    }
    /// A solid through the profiles, in order.
    fn loft(&self, _sections: &[(Profile, Frame)]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot loft"))
    }
    /// Plasticity's Loft of curves: a sheet through `curves` in order, running on from the last back
    /// to the first when `looped`; with `simplify` (Plasticity's default) faces lying flat become
    /// trimmed planes rather than lofted surfaces.
    fn loft_sheet(&self, _curves: &[Path], _looped: bool, _simplify: bool) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot loft curves"))
    }
    /// Plasticity's Loft of faces: a solid through the outer boundaries of `faces` (each a one-face
    /// sheet), in order.
    /// Plasticity's regions: the areas closed off by `curves` (all on the plane through `origin`
    /// square to `normal`) taken together, crossings, overlaps and holes included; each a sheet.
    fn curve_regions(&self, _curves: &[Path], _origin: DVec3, _normal: DVec3) -> Result<Vec<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make regions"))
    }
    /// Faces of the shape lying flat made trimmed planes (Sweep's Simplify), a solid staying a solid.
    fn simplify_flat(&self, _shape: &Self::Solid) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot simplify faces"))
    }
    fn loft_faces(&self, _faces: &[&Self::Solid]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot loft faces"))
    }
    /// Loft of curves with guides (Shift+click): the sheet's sides run along `guides`, each of
    /// which touches every curve. `trim` is Trim overlap's [Guides, Profiles]: Guides cuts open
    /// curves at the outermost guides; without Profiles the sheet runs on to the guides' ends.
    fn loft_sheet_guided(&self, _curves: &[Path], _guides: &[Path], _simplify: bool, _trim: [bool; 2]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot loft curves along guides"))
    }
    /// `profile` swept along `path`; the far end turned by `twist` radians and scaled by `scale`.
    /// Plasticity's Revolve of a curve: the curve turned about the axis into a sheet.
    fn revolve_curve(&self, _curve: &Path, _axis_point: DVec3, _axis_dir: DVec3, _angle: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot revolve curves"))
    }
    /// Plasticity's Extrude of a curve: the curve moved by `shift`, then drawn out along `vector`
    /// into a sheet.
    fn extrude_curve(&self, _curve: &Path, _shift: DVec3, _vector: DVec3) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot extrude curves"))
    }
    /// Plasticity's Sweep of a curve: the curve carried along `path` into a sheet.
    fn sweep_curve(&self, _curve: &Path, _path: &Path) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot sweep curves"))
    }
    fn sweep(&self, _profile: &Profile, _frame: &Frame, _path: &Path, _twist: f64, _scale: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot sweep"))
    }
    /// `profile` swept along `path` following one or two `guides` by `method` (0 Point, 1 Chord, 2
    /// Curve), or without a guide (its path's corners rounded when `round`) kept at its drawn orientation when `parallel` (Plasticity's Sweep options).
    fn sweep_guided(&self, _profile: &Profile, _frame: &Frame, _path: &Path, _guides: &[Path], _method: u8, _parallel: bool, _round: bool) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot sweep along guides"))
    }
    /// A solid through the profiles, in order, its sides running along the `guides`.
    fn loft_guided(&self, _sections: &[(Profile, Frame)], _guides: &[Path]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot loft along guides"))
    }
    /// The numbered faces moved `distance` along their outward normals, the faces around them
    /// stretching to meet them (Plasticity's Offset Face).
    fn offset_faces(&self, _s: &Self::Solid, _faces: &[u32], _distance: f64, _angle: f64) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot offset faces"))
    }
    /// The numbered faces carried by the rigid `motion` (its scale ignored), the faces around them
    /// stretching or shrinking to meet them where they now stand (Plasticity's Move Face).
    fn move_faces(&self, _s: &Self::Solid, _faces: &[u32], _motion: &Motion) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot move faces"))
    }
    /// The numbered edges and their corners carried by the rigid `motion`, the flat faces beside
    /// them tilting to keep them and the edges round those faces following (Plasticity's G or R on
    /// edges).
    fn move_edges(&self, _s: &Self::Solid, _edges: &[u32], _motion: &Motion) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot move edges"))
    }
    /// Hollowed to walls `thickness` thick inside the outer surface, open at the numbered faces
    /// (Plasticity's Shell). The outer faces and edges are traced; the inner walls are new.
    fn shell(&self, _s: &Self::Solid, _faces: &[u32], _thickness: f64) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot shell"))
    }
    /// Plasticity's Cut: the solid split by sheets swept `length` both ways from each path along its
    /// normal. The biggest piece, traced, and the others.
    /// `extra` are further tools: sheets from `face_sheet` or `plane_sheet`, or solids.
    fn cut(&self, _s: &Self::Solid, _cutters: &[(Path, DVec3)], _extra: &[&Self::Solid], _length: f64) -> Result<(Traced<Self::Solid>, Vec<Self::Solid>), KernelError> {
        Err(KernelError::Invalid("this kernel cannot cut"))
    }
    /// Plasticity's Imprint: the numbered faces (every face when empty) split where the sheets of
    /// `cutters` (as for `cut`) cross them. The solid stays whole.
    fn imprint(&self, _s: &Self::Solid, _faces: &[u32], _cutters: &[(Path, DVec3)], _extra: &[&Self::Solid], _length: f64) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot imprint"))
    }
    /// Imprint Curve Body with its options: the numbered faces (all when empty) split along the
    /// paths projected as `project` projects them; `extend` carries open paths on straight past
    /// their ends first (Completion Edge). Edges ending inside a face stay as edges of it.
    fn imprint_projected(&self, _s: &Self::Solid, _faces: &[u32], _cutters: &[(Path, DVec3)], _length: f64, _both: bool, _hide: bool, _extend: i32) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot imprint"))
    }
    /// Plasticity's Project Curve Body: each path carried along its direction, `length` forwards
    /// (and backwards as well when `both`), onto the numbered faces (all when empty). With `hide`,
    /// only the parts seen looking along the direction from the curve. The curves it leaves there.
    fn project(&self, _s: &Self::Solid, _faces: &[u32], _curves: &[(Path, DVec3)], _length: f64, _both: bool, _hide: bool) -> Result<Vec<Path>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot project curves"))
    }
    /// Plasticity's Project Body Body: the curves where two bodies meet.
    /// Plasticity's Isoparam: the curve on a face through `point` along u (v held) or along v.
    /// Deform Curve's face coordinates on numbered face `face`: each point to (s, t, n), s and t
    /// its surface parameters scaled to 0..1 over the face, n its height along the outward normal;
    /// with `map`, (s, t, n) back to points. Also the face's length along u and v through its
    /// middle.
    /// Plasticity's Deform Solid and Sheet: `bodies` wrapped from face `rface` of `reference` onto
    /// face `tface` of `target`, each point keeping its face coordinates (see `face_uvn`) moved by
    /// `opts`. The results come back in the same order.
    fn deform(&self, _bodies: &[&Self::Solid], _reference: &Self::Solid, _rface: u32, _target: &Self::Solid, _tface: u32, _opts: &DeformOptions) -> Result<Vec<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot deform bodies"))
    }
    /// Align Surface: the faces along edge `edge` and their frames at `points`, flat as
    /// web/src/alignSurface.js reads them (see w3d_edge_faces).
    fn edge_faces(&self, _s: &Self::Solid, _edge: u32, _points: &[DVec3]) -> Result<Vec<f64>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot align surfaces"))
    }
    fn face_uvn(&self, _s: &Self::Solid, _face: u32, _map: bool, _points: &[DVec3]) -> Result<([f64; 2], Vec<DVec3>), KernelError> {
        Err(KernelError::Invalid("this kernel cannot deform curves"))
    }
    /// A body taken as `m` (not Default) for a boolean, and whether that runs on without end.
    fn with_material(&self, _s: &Self::Solid, _m: Material) -> Result<(Self::Solid, bool), KernelError> {
        Err(KernelError::Invalid("this kernel takes bodies only as they are"))
    }
    /// Plasticity's Boolean Region: a solid for each part of space the bodies (solids and sheets) close off.
    fn regions(&self, _bodies: &[&Self::Solid]) -> Result<Vec<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make regions"))
    }
    /// Plasticity's Isoparam: `face` split by edges along u (`along_u`) or v, at `params` from 0 to 1
    /// across it, or through `point` when there are none; `subdivide` gives each piece its own part
    /// of the face's B-spline surface.
    fn isoparam_split(&self, _s: &Self::Solid, _face: u32, _along_u: bool, _point: DVec3, _params: &[f64], _subdivide: bool) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot split faces along isoparams"))
    }
    fn isoparam(&self, _s: &Self::Solid, _face: u32, _point: DVec3, _along_u: bool) -> Result<Vec<Path>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot draw isoparams"))
    }
    fn meet(&self, _a: &Self::Solid, _b: &Self::Solid) -> Result<Vec<Path>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot project bodies"))
    }
    /// Plasticity's Project Curve Curve: where the sheets of two curves, each swept `length` both
    /// ways along its direction, meet.
    fn project_curve_curve(&self, _a: &(Path, DVec3), _b: &(Path, DVec3), _length: f64) -> Result<Vec<Path>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot project curves"))
    }
    /// A face as a cutting tool grown `size` past the body: a plane, a whole cylinder, or the face itself.
        /// Plasticity's Project Outline: the outline of the body seen along the plane's normal, drawn on
    /// the plane (`x` fixes its axes), holes through the body included.
    fn project_outline(&self, _s: &Self::Solid, _origin: DVec3, _normal: DVec3, _x: DVec3) -> Result<Vec<Path>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot project outlines"))
    }
    /// Plasticity's SVG and DXF export: the hidden-line drawing of the bodies seen along `toward`
    /// (pointing at the viewer) through `origin`, `x` the drawing's x; curves cut to within `deflection`.
    fn hidden_lines(&self, _solids: &[&Self::Solid], _origin: DVec3, _toward: DVec3, _x: DVec3, _deflection: f64) -> Result<Vec<DrawnLine>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot draw hidden lines"))
    }
    /// Plasticity's Bridge Surface: a sheet from edge `a` of one body to edge `b` of another (or the
    /// same), tangent to their faces; `tension` 1 is a smooth cubic, more carries each side further.
    fn bridge_surface(&self, _a: (&Self::Solid, u32), _b: (&Self::Solid, u32), _same: bool, _tension: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot bridge surfaces"))
    }
    /// Plasticity's Bridge Surface between two crossing sheets of one face each: a round (G2) or
    /// chamfer `width` across where they cross, one piece of each kept (`sense` takes the other).
    /// `trim` (0 both, 1 short, 2 long, 3 none) says what comes back: the new first sheet, second
    /// sheet and bridge body, `None` where there is none.
    fn sheet_fillet(&self, _a: &Self::Solid, _b: &Self::Solid, _width: f64, _chamfer: bool, _sense: [bool; 2], _trim: u8) -> Result<[Option<Self::Solid>; 3], KernelError> {
        Err(KernelError::Invalid("this kernel cannot bridge crossing sheets"))
    }
    /// Plasticity's Patch: a sheet filling one closed loop of `curves` and edges of bodies, each
    /// edge with whether the sheet leaves it tangent to the body. Flat loops give the exact plane.
    fn patch(&self, curves: &[Path], edges: &[(&Self::Solid, Vec<(u32, u32)>)]) -> Result<Self::Solid, KernelError> {
        self.patch_within(curves, edges, 0.0)
    }
    /// Patch, with how far the sheet may stray from its loop (Plasticity's Tolerance, mm); 0 or less
    /// keeps the kernel's own.
    fn patch_within(&self, _curves: &[Path], _edges: &[(&Self::Solid, Vec<(u32, u32)>)], _tolerance: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot patch"))
    }
    /// Patch through Plasticity's guide curves: the sheet passes through `guides` inside the loop.
    fn patch_guided(&self, curves: &[Path], edges: &[(&Self::Solid, Vec<(u32, u32)>)], tolerance: f64, guides: &[Path]) -> Result<Self::Solid, KernelError> {
        if guides.is_empty() { return self.patch_within(curves, edges, tolerance) }
        Err(KernelError::Invalid("this kernel cannot patch through guide curves"))
    }
    /// Patch with quality metrics: returns the sheet and G0/G1/G2 errors.
    /// G0Error: max distance from surface to boundary (mm).
    /// G1Error: max angular deviation from tangency along tangent edges (degrees).
    /// G2Error: max curvature deviation along tangent edges (1/mm).
    fn patch_with_quality(&self, _curves: &[Path], _edges: &[(&Self::Solid, Vec<(u32, u32)>)], _tolerance: f64, _guides: &[Path]) -> Result<(Self::Solid, f64, f64, f64), KernelError> {
        Err(KernelError::Invalid("this kernel cannot patch with quality metrics"))
    }
    /// Plasticity's Patch › Method: the `target` sheet trimmed by `edges` of the `base` sheet, to the
    /// hole they close round (`hole`) or where the base sheet ends.
    fn patch_trim(&self, _target: &Self::Solid, _base: &Self::Solid, _edges: &[u32], _hole: bool) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot trim a patch"))
    }
    /// Plasticity's Thicken: a sheet made solid, `front` along its faces' normals and `back` behind them.
    fn thicken(&self, _s: &Self::Solid, _front: f64, _back: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot thicken"))
    }
    /// Plasticity's Thicken Face on a solid: `faces` made a solid of their own, `front` out of the
    /// body and `back` into it, the ends cut where the other faces lie.
    fn thicken_faces(&self, _s: &Self::Solid, _faces: &[u32], _front: f64, _back: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot thicken faces"))
    }
    /// Surface control points moved (G on a face's points, Slide Surface CV): (face, pole, offset)
    /// each, poles numbered as `face_poles` gives them (rows of u, v fastest). Faces and edges keep
    /// their numbers; an edge shared with another face must stay where it is.
    fn move_face_poles(&self, _s: &Self::Solid, _moves: &[(u32, u32, DVec3)]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot move surface control points"))
    }
    /// Plasticity's Subdivide on faces: their spans doubled in u and v (a face that isn't a B-spline
    /// becomes one exactly first), shape unchanged; faces and edges keep their numbers.
    fn subdivide_faces(&self, _s: &Self::Solid, _faces: &[u32]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot subdivide faces"))
    }
    /// Plasticity's Rebuild Face: `faces` given new B-spline surfaces, edges and trims kept, faces
    /// and edges keeping their numbers.
    fn rebuild_faces(&self, _s: &Self::Solid, _faces: &[u32], _how: &FaceRebuild) -> Result<(Self::Solid, Vec<RebuiltFace>), KernelError> {
        Err(KernelError::Invalid("this kernel cannot rebuild faces"))
    }
    /// Plasticity's Raise Surface Degree: `faces` with their U and V degree raised by one (a face
    /// that isn't a B-spline is first fitted as one), faces and edges keeping their numbers.
    fn raise_faces(&self, _s: &Self::Solid, _faces: &[u32]) -> Result<(Self::Solid, Vec<RebuiltFace>), KernelError> {
        Err(KernelError::Invalid("this kernel cannot raise the degree of faces"))
    }
    /// Plasticity's Remove Nominal Surface: `faces` that aren't B-splines made into ones (degree 3,
    /// within 1e-3 mm), so their control points show and can be moved; faces keep their numbers.
    fn nominal_faces(&self, _s: &Self::Solid, _faces: &[u32]) -> Result<(Self::Solid, Vec<RebuiltFace>), KernelError> {
        Err(KernelError::Invalid("this kernel cannot remove nominal surfaces"))
    }
    /// Plasticity's Toggle Surface Curvature: `n + 1` comb teeth along edge `edge` of `s`.
    fn edge_curvature(&self, _s: &Self::Solid, _edge: u32, _n: usize) -> Result<Vec<CombTooth>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot measure edge curvature"))
    }
    /// Plasticity's Offset Edge on any faces: the faces either side of `edges` of `s` on `side` (0
    /// or 1, 2 for both), and the tube of radius `d` round the edges that meets them at the offset.
    fn offset_edge_tools(&self, _s: &Self::Solid, _edges: &[u32], _d: f64, _side: u32) -> Result<(Vec<u32>, Self::Solid), KernelError> {
        Err(KernelError::Invalid("this kernel cannot offset edges"))
    }
    /// Plasticity's Unwrap Face: face `face` of `s` laid flat on the XY plane as a sheet, under the
    /// face's centre. Planes, cylinders and cones keep their lengths; other faces are flattened
    /// conformally with their area kept.
    fn unwrap_face(&self, _s: &Self::Solid, _face: u32) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot unwrap faces"))
    }
    /// Plasticity's Untrim: a sheet of the whole surface under face `face` of `s`, with the face's
    /// edges imprinted on it when `keep_edges`.
    fn untrim_face(&self, _s: &Self::Solid, _face: u32, _keep_edges: bool) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot untrim faces"))
    }
    /// Plasticity's Match Face: `faces` of the solid replaced by the surface of `target`'s face
    /// `tface`, the body grown out to it or cut back to it. A positive `caps[i]` stops face `i`
    /// growing further out than that (Grow Fixed).
    /// solver: "constrained" (default) or "xnurbs" - the method for solving the surface match
    /// skew: -1 to 1, how the sheet's UV flow is biased along the matched edge
    fn match_faces(&self, _s: &Self::Solid, _faces: &[u32], _target: &Self::Solid, _tface: u32, _caps: &[f64], _solver: &str, _skew: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot match faces"))
    }
    /// Extend Sheet's Limit: the sheet carried on past its open `edge` until it first meets `target`
    /// (Minimal), on through a solid target until it comes out of the far side (Outside), or past
    /// where it leaves the target from inside (Inside).
    /// Extend Sheet with Modify off: what `grown` (sheet `s` extended) added, alone.
    fn extension_only(&self, _s: &Self::Solid, _grown: &Self::Solid) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot keep an extension apart"))
    }
    fn extend_sheet_to(&self, _s: &Self::Solid, _edge: u32, _target: &Self::Solid, _shape: SheetExtension, _how: SheetLimit) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot extend sheets to a body"))
    }
    /// Plasticity's Extend Sheet: the sheet grown `distance` past its open `edge` in the given shape.
    fn extend_sheet(&self, _s: &Self::Solid, _edge: u32, _distance: f64, _shape: SheetExtension) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot extend sheets"))
    }
    /// Plasticity's Join for sheets: the sheets sewn where their open edges meet into one body; a
    /// closed result is a solid.
    fn join_sheets(&self, _sheets: &[&Self::Solid]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot join sheets"))
    }
    /// Plasticity's Scale along X, Y or Z: every point p goes to `pivot` + `m` (p − `pivot`), `m`
    /// a 3 × 3 matrix (column-major), so the body can stretch more one way than another.
    fn stretch(&self, _s: &Self::Solid, _pivot: DVec3, _m: glam::DMat3) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot stretch bodies"))
    }
    /// Plasticity's Unjoin: each face as a sheet of its own (`faces`), or each separate shell or solid.
    fn unjoin(&self, _s: &Self::Solid, _faces: bool) -> Result<Vec<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot unjoin"))
    }
    fn face_sheet(&self, _s: &Self::Solid, _face: u32, _size: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot cut with faces"))
    }
    /// Face `face` of `s` revolved about an axis (angle in radians) into a solid, curved or flat,
    /// holes and all.
    fn revolve_face(&self, _s: &Self::Solid, _face: u32, _axis_point: DVec3, _axis_dir: DVec3, _angle: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot revolve faces"))
    }
    /// Face `face` of `s` carried along `path` into a solid.
    fn sweep_face(&self, _s: &Self::Solid, _face: u32, _path: &Path) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot sweep faces"))
    }
    /// A plane as a cutting tool, a square `size` each way.
    /// A sheet of one B-spline surface given as numbers: u and v degrees, pole counts, flat knot
    /// counts, the flat u then v knots, then the poles (x, y, z), rows along u. Constrained Surface
    /// fits these in the UI.
    fn spline_sheet(&self, _data: &[f64]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make spline sheets"))
    }
    /// A body of flat polygon faces: the vertex count, the vertices (x, y, z), then each face as its
    /// corner count and corner indices. Closed meshes make solids, open ones sheets. The Blender
    /// bridge's Outbox sends plain meshes this way.
    fn polyhedron(&self, _data: &[f64]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make bodies from meshes"))
    }
    fn plane_sheet(&self, _origin: DVec3, _normal: DVec3, _size: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot cut with planes"))
    }
    /// Plasticity's Draft Face: the numbered faces tilted by `angle` radians about the neutral plane
    /// through `origin` square to `neutral` (the pull, or Taper Method Surface's reference normal);
    /// positive closes them in along the pull.
    #[allow(clippy::too_many_arguments)]
    fn draft_faces(&self, _s: &Self::Solid, _faces: &[u32], _pull: DVec3, _origin: DVec3, _neutral: DVec3, _angle: f64, _each: &[[f64; 4]]) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot draft faces"))
    }
    /// Faces on one surface and edges on one curve merged (Delete Redundant Topology).
    fn unify(&self, _s: &Self::Solid) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot merge faces"))
    }
    /// The numbered edges dissolved, the faces either side merged into one (Dissolve, Backspace).
    fn dissolve_edges(&self, _s: &Self::Solid, _edges: &[u32]) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot dissolve edges"))
    }
    /// The same faces facing the other way (Reverse Sheet). Faces and edges keep their numbers.
    fn reversed(&self, _s: &Self::Solid) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot reverse sheets"))
    }
    /// Numbers of the edges that bound only one face, a sheet's open sides (Find Boundary Edges).
    fn boundary_edges(&self, _s: &Self::Solid) -> Vec<u32> { Vec::new() }
    /// Per numbered edge, the largest angle in degrees between the normals of the two faces it
    /// joins: 0 for a tangent (G1) join, -1 where it does not join two faces.
    fn edge_angles(&self, _s: &Self::Solid) -> Vec<f64> { Vec::new() }
    /// Per numbered face, the surface it lies on when Dimension can size it.
    fn face_surfaces(&self, _s: &Self::Solid) -> Vec<FaceSurface> { Vec::new() }
    /// Per numbered face, its surface's control points as rows (u slowest); empty where it has none.
    fn face_poles(&self, _s: &Self::Solid) -> Vec<Vec<Vec<DVec3>>> { Vec::new() }
    /// Forgets a body's cached facets, so `tessellate` can make coarser ones.
    fn clear_mesh(&self, _s: &Self::Solid) {}
    /// What `rounded` (the body with a round) took off `body`, kept only on the side each plane
    /// (a point and the normal pointing to the side kept) faces: a fillet's limit points.
    fn round_piece(&self, _body: &Self::Solid, _rounded: &Self::Solid, _a: (DVec3, DVec3), _b: (DVec3, DVec3)) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot limit a round"))
    }
    /// Plasticity's Conic and G2 fillet shapes: the numbered round `faces` of `s` given a conic
    /// section of rho `tension` (or a G2 one when `g2`) between the same spring lines. Faces and
    /// edges keep their numbers.
    fn reshape_fillets(&self, _s: &Self::Solid, _faces: &[u32], _g2: bool, _tension: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot shape fillets"))
    }
    /// Each of `faces` (rounds a fillet made) made flat between the same spring lines: a chamfer
    /// whose setback on each face follows the round's (a variable chamfer from a variable round).
    fn flatten_fillets(&self, _s: &Self::Solid, _faces: &[u32]) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make variable chamfers"))
    }
    /// Numbers of the faces that look like fillets; with `seeds`, the fillet chains holding them.
    fn fillet_faces(&self, _s: &Self::Solid, _seeds: &[u32]) -> Vec<u32> { Vec::new() }
    /// The numbered faces deleted and the gap closed by the faces around them (Remove Face).
    fn remove_faces(&self, _s: &Self::Solid, _faces: &[u32]) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot remove faces"))
    }
    /// The numbered fillet faces made again at `radius` (Dimension on a fillet).
    fn refillet(&self, _s: &Self::Solid, _faces: &[u32], _radius: f64) -> Result<Traced<Self::Solid>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot resize fillets"))
    }
    /// A copy reflected in the plane through `origin` with normal `normal`.
    fn mirror(&self, _s: &Self::Solid, _origin: DVec3, _normal: DVec3) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot mirror"))
    }
    /// A ball of `radius` around `center`.
    fn sphere(&self, _center: DVec3, _radius: f64) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot make spheres"))
    }
    /// `n + 1` points along the path, for drawing curves like splines that only the kernel knows.
    fn sample(&self, _path: &Path, _n: usize) -> Result<Vec<DVec3>, KernelError> {
        Err(KernelError::Invalid("this kernel cannot sample curves"))
    }
    /// Whether the kernel's own checker accepts the shape.
    fn is_valid(&self, s: &Self::Solid) -> bool;
    fn tessellate(&self, s: &Self::Solid, tolerance: f64) -> Result<Tessellation, KernelError>;
    /// Facets at the Blender bridge's Refacet settings, leaving the display facets alone: `p` is
    /// [edge chord tolerance, edge angle (radians), face plane tolerance, face angle, min size,
    /// Simplify Radial Surfaces (1 lays cylinders and cones as strips along their rulings)].
    /// Only positions, indices and face ids are filled.
    fn refacet(&self, _s: &Self::Solid, _p: [f64; 6]) -> Result<Tessellation, KernelError> {
        Err(KernelError::Refused("this kernel can't refacet".into()))
    }
    /// Whether some face's curvature reverses along an isoline (Export Mesh's Inflect).
    fn has_inflection(&self, _s: &Self::Solid) -> bool { false }
    fn write_step(&self, s: &Self::Solid, path: &std::path::Path) -> Result<(), KernelError>;
    fn read_step(&self, path: &std::path::Path) -> Result<Self::Solid, KernelError>;
    /// IGES out and in (Plasticity 26 reads and writes it through HOOPS Exchange; see the teardown).
    fn write_iges(&self, _s: &Self::Solid, _path: &std::path::Path) -> Result<(), KernelError> {
        Err(KernelError::Invalid("this kernel cannot write IGES"))
    }
    fn read_iges(&self, _path: &std::path::Path) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot read IGES"))
    }
    /// The exact shape in the kernel's own text format, for the native file.
    /// Names the format [`Kernel::to_native`] writes, so a file is only read by a kernel that can.
    fn native_format(&self) -> &'static str;
    fn to_native(&self, s: &Self::Solid) -> Result<String, KernelError>;
    fn from_native(&self, text: &str) -> Result<Self::Solid, KernelError>;

    /// Rhino .3dm export via openNURBS (cadmpeg-codec-rhino).
    fn write_3dm(&self, _s: &Self::Solid, _path: &std::path::Path) -> Result<(), KernelError> {
        Err(KernelError::Invalid("this kernel cannot write .3dm"))
    }
    /// Rhino .3dm import via openNURBS (cadmpeg-codec-rhino).
    fn read_3dm(&self, _path: &std::path::Path) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot read .3dm"))
    }

    /// An ACIS .sat or .sab file as one shape. Kernels without a reader refuse.
    fn read_sat(&self, _path: &std::path::Path) -> Result<Self::Solid, KernelError> {
        Err(KernelError::Invalid("this kernel cannot read SAT files"))
    }

    /// Evaluate a Catmull-Clark subdivision surface from a cage.
    /// Returns the refined mesh and bicubic B-spline patches representing the limit surface.
    fn subdivide_cage(&self, cage: &SubdCage, options: &SubdivOptions) -> Result<SubdivResult<Self::Solid>, KernelError>;

    /// Convert a closed SubD cage directly to a solid (NURBS/B-spline faces).
    fn cage_to_solid(&self, cage: &SubdCage, options: &SubdivOptions) -> Result<Self::Solid, KernelError>;
}
