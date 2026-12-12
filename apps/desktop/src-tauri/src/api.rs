//! What the viewport can ask of the model, as plain data. Kept apart from Tauri so it can be tested
//! without a window.

use std::path::PathBuf;

use glam::DVec3;
use serde::{Deserialize, Serialize};
use w3d_kernel::document::{BodyId, Document, FormRequest as FormKindRequest, Projection, Tools};
use w3d_kernel::engine::Engine;
use w3d_kernel::occt::Occt;
use w3d_kernel::blend::FilletShape;
use w3d_kernel::{extrude, file, form, ArraySpec, Primitive, FormParams, Blend, BlendParams, BooleanOp, Material, Materials, Curve, CurveId, CurveShape, GuideRef, ExtrudeParams, ExtrudeResult, Frame, Kernel, KernelError, Motion, Operation, Profile, Ref, Refs, FaceRebuild, RebuiltFace, SheetExtension, Tessellation, SubdCage, SubdivOptions, BsplinePatch};

/// Chord tolerance for display meshes, in millimetres.
const MESH_TOLERANCE: f64 = 0.05;
/// Preferences › Performance › CPU facet quality, as f64 bits: the tolerance is MESH_TOLERANCE over it.
static MESH_QUALITY: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0x3FF0_0000_0000_0000);
fn mesh_tolerance() -> f64 { MESH_TOLERANCE / f64::from_bits(MESH_QUALITY.load(std::sync::atomic::Ordering::Relaxed)) }

/// Draw the bodies with finer (above 1) or coarser facets from now on; the scene comes back redrawn.
pub fn set_mesh_quality(m: &Model, quality: f64) -> Result<Vec<Body>, String> {
    if !(0.25..=4.0).contains(&quality) { return Err("the facet quality runs from 0.25 to 4".into()) }
    MESH_QUALITY.store(quality.to_bits(), std::sync::atomic::Ordering::Relaxed);
    m.call(|doc| {
        for id in doc.ids() { if let Some(s) = doc.get(id) { doc.kernel.clear_mesh(s) } }
        bodies(doc)
    })
}

pub type Model = Engine<Occt>;

/// The cube every new document starts with: 50 mm on each side, standing on the ground centred on
/// the user's Z axis, as Plasticity's cube sits (its XYZ reads 0, 0 and half the height).
fn seed(doc: &mut Document<Occt>) {
    let body = doc.kernel.box_from_corners(DVec3::new(-25.0, 0.0, -25.0), DVec3::new(25.0, 50.0, 25.0));
    doc.replace_all([(1, body, None)], 2, 1);
}

/// A new document: the user's startup scene (File › Save As Startup Scene) when there is one that
/// opens, else the seed cube.
fn fresh(doc: &mut Document<Occt>, startup: Option<&std::path::Path>) {
    doc.app_state = None;
    if let Some(path) = startup.filter(|p| p.exists()) {
        match file::open(doc, path) {
            Ok(()) => return,
            Err(e) => eprintln!("startup scene {} not opened: {e}", path.display()),
        }
    }
    seed(doc);
}

pub fn start() -> Model { start_with(None) }

/// A model holding the 80 × 30 × 50 mm enclosure blank instead of the cube, which the tests are
/// written on.
pub fn start_enclosure() -> Model {
    let engine = Engine::new(|| Occt);
    engine.call(|doc| {
        let body = doc.kernel.box_from_corners(DVec3::new(-40.0, 0.0, -25.0), DVec3::new(40.0, 30.0, 25.0));
        doc.replace_all([(1, body, None)], 2, 1);
    });
    engine
}

/// The model at launch, from the startup scene at `startup` if there is one.
pub fn start_with(startup: Option<PathBuf>) -> Model {
    let engine = Engine::new(|| Occt);
    engine.call(move |doc| fresh(doc, startup.as_deref()));
    engine
}

/// An error the viewport can act on: what to tell the user, and the edges to point at if the
/// kernel named any.
#[derive(Serialize, Debug)]
pub struct ApiError {
    pub message: String,
    pub edges: Vec<u32>,
}

impl From<KernelError> for ApiError {
    fn from(e: KernelError) -> Self {
        let edges = if let KernelError::Blend { edges, .. } = &e { edges.clone() } else { vec![] };
        ApiError { message: e.to_string(), edges }
    }
}

impl From<String> for ApiError {
    fn from(message: String) -> Self { ApiError { message, edges: vec![] } }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Body {
    pub id: BodyId,
    /// x, y, z per vertex.
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
    /// The B-rep face each triangle belongs to.
    pub face_ids: Vec<u32>,
    /// Per face: its plane if flat, else null.
    pub face_planes: Vec<Option<FacePlane>>,
    /// Each edge as a polyline, x, y, z per point.
    pub edges: Vec<Vec<f32>>,
    pub volume: f64,
    /// Faces that enclose no solid (a Patch's sheet): listed under SHEETS, with no volume.
    pub sheet: bool,
    /// Persistent ids of the faces and edges, by number; empty for previews of new geometry.
    /// A selection kept as refs survives edits that renumber the body.
    pub face_refs: Vec<Ref>,
    pub edge_refs: Vec<Ref>,
    /// The document revision this body was drawn from.
    pub revision: u64,
    /// The surface normal at each position (x, y, z), out of the body; for the Blender bridge,
    /// not the viewport, so never sent to the UI. Empty when unknown (a Refacet's mesh).
    #[serde(skip)]
    pub normals: Vec<f32>,
}

#[derive(Serialize, Debug)]
pub struct FacePlane {
    pub origin: [f64; 3],
    pub normal: [f64; 3],
}

#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ProfileShape {
    Rect { width: f64, height: f64 },
    Circle { radius: f64 },
}

#[derive(Deserialize, Debug, Clone, Copy, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OpChoice {
    /// Join pulling out, cut pushing in.
    #[default]
    Auto,
    Union,
    Difference,
    Intersect,
    New,
    /// Shift+Q: cut the body in two along the extrude.
    Slice,
}

/// What to extrude: a push/pull sketch (`profile` at `origin`), a drawn region (`region`, a closed
/// curve's id) or a face of the target (`face`).
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExtrudeRequest {
    /// The body to join or cut; none for a separate body.
    pub target: Option<BodyId>,
    /// More target bodies (Plasticity's Extrude takes every selected solid as a target).
    #[serde(default)]
    pub targets: Vec<BodyId>,
    /// A mixed selection: curves selected with the region or faces, drawn out into sheets along
    /// `sheet_direction` in the same step.
    #[serde(default)]
    pub sheets: Vec<CurveId>,
    #[serde(default)]
    pub sheet_direction: Option<[f64; 3]>,
    /// Regions of crossing, touching or nested curves (Plasticity's regions of all coplanar curves
    /// together): the curves taken together, and which of their regions to extrude.
    #[serde(default)]
    pub arrangement: Vec<CurveId>,
    #[serde(default)]
    pub pieces: Vec<u32>,
    #[serde(default)]
    pub origin: [f64; 3],
    #[serde(default = "up")]
    pub normal: [f64; 3],
    #[serde(default = "east")]
    pub x_axis: [f64; 3],
    pub profile: Option<ProfileShape>,
    #[serde(default)]
    pub region: Option<CurveId>,
    #[serde(default)]
    pub face: Option<u32>,
    pub distance: f64,
    #[serde(default)]
    pub new_body: bool,
    /// Plasticity's Q, W, Shift+E and B inside Extrude.
    #[serde(default)]
    pub op: OpChoice,
    /// The other way as well (S locks it to `distance`).
    #[serde(default)]
    pub back: f64,
    /// Radians the sides lean in (A).
    #[serde(default)]
    pub angle: f64,
    /// Wall thickness; zero for a filled solid (Shift+T).
    #[serde(default)]
    pub thickness: f64,
    /// Plasticity's second Thickness: the walls also reach this far outside the outline.
    #[serde(default)]
    pub thickness2: f64,
    /// Freestyle (F): the direction to extrude in instead of the normal.
    #[serde(default)]
    pub direction: Option<[f64; 3]>,
    /// More faces of the same body to extrude with `face`.
    #[serde(default)]
    pub faces: Vec<u32>,
    /// Individual (I): each face along its own normal.
    #[serde(default)]
    pub individual: bool,
    /// More regions extruded with `region`, and the regions inside them cut out as holes.
    #[serde(default)]
    pub more_regions: Vec<CurveId>,
    /// T: after a union, difference, intersect or slice, keep the extruded shape as a body too.
    #[serde(default)]
    pub keep: bool,
    #[serde(default)]
    pub holes: Vec<CurveId>,
    /// Plasticity's Extrude of curves: these curves become sheets along `direction` (required).
    #[serde(default)]
    pub curves: Vec<CurveId>,
}

fn east() -> [f64; 3] { [1.0, 0.0, 0.0] }

#[derive(Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Outcome { Join, Cut, Intersect, New, Slice, None }

#[derive(Serialize, Debug)]
pub struct Preview {
    pub outcome: Outcome,
    /// The extruded profile alone, drawn as a translucent phantom.
    pub tool: Option<Body>,
    /// The target body as it would be after the join or cut.
    pub result: Option<Body>,
    /// For a slice, the part cut off, which becomes a new body.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub piece: Option<Body>,
    /// More new sheets (Extrude of several curves): the tool is the first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub more: Vec<Body>,
    /// Extrude with several targets: the other targets as they would be (each under its own id).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub others: Vec<Body>,
    /// Targets a union folds into the first, which go.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub folded: Vec<BodyId>,
}

#[derive(Serialize, Debug)]
pub struct Committed {
    pub id: BodyId,
    pub scene: Vec<Body>,
}

fn body(k: &Occt, id: BodyId, solid: &<Occt as Kernel>::Solid) -> Result<Body, String> {
    let t: Tessellation = k.tessellate(solid, mesh_tolerance()).map_err(|e| e.to_string())?;
    Ok(Body {
        id,
        volume: if k.is_sheet(solid) { 0.0 } else { t.volume() },
        sheet: k.is_sheet(solid),
        positions: t.positions.iter().flatten().map(|&c| c as f32).collect(),
        indices: t.indices,
        face_ids: t.face_ids,
        face_planes: t.face_planes.iter().map(|p| p.map(|p| FacePlane { origin: p.origin.to_array(), normal: p.normal.to_array() })).collect(),
        edges: t.edges.iter().map(|e| e.iter().flatten().map(|&c| c as f32).collect()).collect(),
        face_refs: vec![],
        edge_refs: vec![],
        revision: 0,
        normals: t.normals.iter().flatten().map(|&c| c as f32).collect(),
    })
}

/// A committed body, with its refs and the document revision.
fn doc_body(doc: &Document<Occt>, id: BodyId) -> Result<Body, String> {
    let mut b = body(&doc.kernel, id, doc.get(id).ok_or("no such body")?)?;
    let Refs { faces, edges } = doc.refs(id).cloned().unwrap_or_default();
    (b.face_refs, b.edge_refs, b.revision) = (faces, edges, doc.revision());
    Ok(b)
}

/// The Blender bridge's Refacet settings (Plasticity's add-on: Tolerance, Angle and the Advanced
/// tolerances). Tolerances are millimetres, angles radians.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(default)]
pub struct Refacet {
    pub tolerance: f64,
    pub angle: f64,
    pub min_width: f64,
    /// No facet edge longer than this (mm; 0: no limit). OpenCascade's mesher has no maximum facet
    /// size, so longer triangles are split afterwards.
    pub max_width: f64,
    pub edge_chord_tolerance: Option<f64>,
    pub edge_angle_tolerance: Option<f64>,
    pub face_plane_tolerance: Option<f64>,
    pub face_angle_tolerance: Option<f64>,
    /// Ngon output: flat faces get coarse facets (a plane angle of 45°, as Plasticity sends).
    pub ngon: bool,
}

impl Default for Refacet {
    fn default() -> Self {
        Refacet { tolerance: 0.01, angle: 0.45, min_width: 0.0, max_width: 0.0, edge_chord_tolerance: None, edge_angle_tolerance: None, face_plane_tolerance: None, face_angle_tolerance: None, ngon: false }
    }
}

impl Refacet {
    /// What the kernel's mesher takes: [edge chord, edge angle, face plane, face angle, min size],
    /// held to ranges that stay quick (no finer than 0.001 mm, angles 0.01 to 1.5 radians).
    pub fn params(&self) -> [f64; 6] {
        let tol = |t: f64| if t.is_finite() { t.clamp(0.001, 10.0) } else { 0.01 };
        let ang = |a: f64| if a.is_finite() { a.clamp(0.01, 1.5) } else { 0.45 };
        let face_angle = self.face_angle_tolerance.unwrap_or(if self.ngon { std::f64::consts::FRAC_PI_4 } else { self.angle });
        [
            tol(self.edge_chord_tolerance.unwrap_or(self.tolerance)),
            ang(self.edge_angle_tolerance.unwrap_or(self.angle)),
            tol(self.face_plane_tolerance.unwrap_or(self.tolerance)),
            ang(face_angle),
            if self.min_width.is_finite() { self.min_width.max(0.0) } else { 0.0 },
            0.0,
        ]
    }
}

/// Triangles split, longest side first, until no side is longer than `max` (Refacet's Max Width);
/// each half keeps its face and winding. A side shared by two triangles is split at the same
/// points from both, so the facets stay joined.
pub fn limit_edges(positions: &mut Vec<[f64; 3]>, indices: &[u32], face_ids: &[u32], max: f64) -> (Vec<u32>, Vec<u32>) {
    if !(max > 0.0) || !max.is_finite() { return (indices.to_vec(), face_ids.to_vec()) }
    let mut mids = std::collections::HashMap::new();
    let (mut out, mut faces) = (vec![], vec![]);
    let mut stack: Vec<([u32; 3], u32)> = indices.chunks_exact(3).zip(face_ids).map(|(t, &f)| ([t[0], t[1], t[2]], f)).collect();
    let len = |p: &Vec<[f64; 3]>, a: u32, b: u32| { let (a, b) = (p[a as usize], p[b as usize]); ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt() };
    let mut guard = 0usize;
    while let Some(([a, b, c], f)) = stack.pop() {
        let e = [len(positions, a, b), len(positions, b, c), len(positions, c, a)];
        let m = e[0].max(e[1]).max(e[2]);
        guard += 1;
        if m <= max || guard > 2_000_000 { out.extend([a, b, c]); faces.push(f); continue }
        let mut mid = |x: u32, y: u32| -> u32 {
            *mids.entry((x.min(y), x.max(y))).or_insert_with(|| {
                let (p, q) = (positions[x as usize], positions[y as usize]);
                positions.push([(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0, (p[2] + q[2]) / 2.0]);
                positions.len() as u32 - 1
            })
        };
        if m == e[0] { let d = mid(a, b); stack.push(([a, d, c], f)); stack.push(([d, b, c], f)); }
        else if m == e[1] { let d = mid(b, c); stack.push(([a, b, d], f)); stack.push(([a, d, c], f)); }
        else { let d = mid(c, a); stack.push(([a, b, d], f)); stack.push(([d, b, c], f)); }
    }
    (out, faces)
}

/// The bridge's Refacet answer, reading the request's settings.
pub fn bridge_refacet(m: std::sync::Arc<Model>) -> crate::bridge::RefacetFn {
    std::sync::Arc::new(move |ids, req| {
        let r: Refacet = serde_json::from_value(req.clone()).map_err(|e| format!("bad Refacet settings: {e}"))?;
        refacet(&m, ids, r)
    })
}

/// The bodies `ids` faceted at `r` (Blender bridge Refacet); ids that aren't bodies are skipped.
pub fn refacet(m: &Model, ids: Vec<BodyId>, r: Refacet) -> Result<Vec<Body>, String> {
    let p = r.params();
    m.call(move |doc| {
        let mut out = vec![];
        for id in ids {
            let Some(solid) = doc.get(id) else { continue };
            let mut t = doc.kernel.refacet(solid, p).map_err(|e| e.to_string())?;
            (t.indices, t.face_ids) = limit_edges(&mut t.positions, &t.indices, &t.face_ids, r.max_width);
            out.push(Body {
                id,
                volume: 0.0,
                sheet: doc.kernel.is_sheet(solid),
                positions: t.positions.iter().flatten().map(|&c| c as f32).collect(),
                indices: t.indices,
                face_ids: t.face_ids,
                face_planes: vec![],
                edges: vec![],
                face_refs: vec![],
                edge_refs: vec![],
                revision: doc.revision(),
                normals: vec![],
            });
        }
        Ok(out)
    })
}

fn bodies(doc: &Document<Occt>) -> Result<Vec<Body>, String> {
    doc.ids().into_iter().map(|id| doc_body(doc, id)).collect()
}

impl ExtrudeRequest {
    /// For an extrude of curves: the direction, after checking the request asks for a new sheet.
    /// The direction the curves of a mixed selection are drawn out in.
    fn sheet_dir(&self) -> Result<DVec3, String> {
        self.sheet_direction.map(DVec3::from_array).ok_or_else(|| "say which way to extrude the curves".to_string())
    }

    fn curve_direction(&self) -> Result<DVec3, String> {
        if !matches!(self.operation(), Operation::Auto | Operation::NewBody) { return Err("a curve makes a sheet, a new body; pick a region or face to join, cut or intersect".into()) }
        if self.angle.abs() > 1e-12 || self.thickness.abs() > 1e-12 || self.thickness2.abs() > 1e-12 { return Err("angle and thickness take a region or face; set them back to 0".into()) }
        self.direction.map(DVec3::from_array).ok_or_else(|| "say which way to extrude the curves".to_string())
    }

    fn operation(&self) -> Operation {
        match self.op {
            _ if self.new_body => Operation::NewBody,
            OpChoice::Auto => Operation::Auto,
            OpChoice::Union => Operation::Union,
            OpChoice::Difference => Operation::Difference,
            OpChoice::Intersect => Operation::Intersect,
            OpChoice::New => Operation::NewBody,
            OpChoice::Slice => Operation::Slice,
        }
    }

    fn params(&self, doc: &Document<Occt>) -> Result<ExtrudeParams, String> {
        if let Some(id) = self.region {
            let p = doc.regions_params(id, &self.more_regions, &self.holes, self.distance, self.operation()).map_err(|e| e.to_string())?;
            return Ok(ExtrudeParams { back: self.back, angle: self.angle, thickness: self.thickness, outer: self.thickness2, direction: self.direction.map(DVec3::from_array), ..p });
        }
        let profile = match self.profile {
            Some(ProfileShape::Rect { width, height }) => Profile::rectangle(width, height),
            Some(ProfileShape::Circle { radius }) => Profile::Circle { center: (0.0, 0.0), radius },
            None if self.face.is_some() || !self.arrangement.is_empty() => Profile::rectangle(1.0, 1.0),
            None => return Err("say what to extrude: a profile, a region or a face".into()),
        };
        Ok(ExtrudeParams {
            profile,
            frame: Frame::new(DVec3::from_array(self.origin), DVec3::from_array(self.x_axis), DVec3::from_array(self.normal)),
            distance: self.distance,
            back: self.back,
            angle: self.angle,
            thickness: self.thickness,
            outer: self.thickness2,
            operation: self.operation(),
            face: self.face,
            direction: self.direction.map(DVec3::from_array),
            more_faces: self.faces.clone(),
            individual: self.individual,
            more_regions: vec![],
        })
    }
}

pub fn scene(m: &Model) -> Result<Vec<Body>, String> {
    m.call(|doc| bodies(doc))
}

/// `None` means a newer drag arrived first and this one was skipped.
pub fn preview(m: &Model, req: ExtrudeRequest) -> Option<Result<Preview, String>> {
    m.preview(move |doc| {
        if !req.curves.is_empty() {
            let sheets = match doc.preview_extrude_curves(&req.curves, req.curve_direction()?, req.distance, req.back) {
                Err(KernelError::NoOp) => return Ok(Preview { outcome: Outcome::None, tool: None, result: None, piece: None, more: vec![], others: vec![], folded: vec![] }),
                r => r.map_err(|e| e.to_string())?,
            };
            let mut all = sheets.iter().map(|s| body(&doc.kernel, 0, s)).collect::<Result<Vec<_>, _>>()?;
            let tool = Some(all.remove(0));
            return Ok(Preview { outcome: Outcome::New, tool, result: None, piece: None, more: all, others: vec![], folded: vec![] });
        }
        let p = req.params(doc)?;
        let many = match if req.arrangement.is_empty() { doc.preview_extrude_many(req.target, &req.targets, &p) } else { doc.preview_extrude_pieces(req.target, &req.targets, &p, &req.arrangement, &req.pieces) } {
            Err(KernelError::NoOp) => return Ok(Preview { outcome: Outcome::None, tool: None, result: None, piece: None, more: vec![], others: vec![], folded: vec![] }),
            r => r.map_err(|e| e.to_string())?,
        };
        let tool = if req.arrangement.is_empty() { extrude::tool(&doc.kernel, req.target.and_then(|id| doc.get(id)), &p) } else { doc.region_pieces_tool(&req.arrangement, &req.pieces, &p) }.map_err(|e| e.to_string())?;
        let tool = Some(body(&doc.kernel, 0, &tool)?);
        let mut changed = many.changed.into_iter();
        let (target, result) = match (changed.next(), many.new) {
            (Some((id, r)), _) => (Some(id), r),
            (None, Some(s)) => (None, ExtrudeResult::New(s)),
            (None, None) => return Err("nothing to do".to_string()),
        };
        let mut out = preview_of(doc, target, result, tool)?;
        for (id, r) in changed {
            match r {
                ExtrudeResult::Replace { solid, .. } => out.others.push(body(&doc.kernel, id, &solid)?),
                ExtrudeResult::Slice { solid, piece, .. } => { out.others.push(body(&doc.kernel, id, &solid)?); out.more.push(body(&doc.kernel, 0, &piece)?); }
                ExtrudeResult::New(_) => {}
            }
        }
        out.folded = many.folded;
        if !req.sheets.is_empty() {
            for s in doc.preview_extrude_curves(&req.sheets, req.sheet_dir()?, req.distance, req.back).map_err(|e| e.to_string())? { out.more.push(body(&doc.kernel, 0, &s)?); }
        }
        Ok(out)
    })
}

pub fn commit(m: &Model, req: ExtrudeRequest) -> Result<Committed, String> {
    m.call(move |doc| {
        if !req.curves.is_empty() {
            let ids = doc.commit_extrude_curves(&req.curves, req.curve_direction()?, req.distance, req.back).map_err(|e| e.to_string())?;
            return Ok(Committed { id: *ids.last().ok_or("nothing to do")?, scene: bodies(doc)? });
        }
        let p = req.params(doc)?;
        // T keep tools: the extruded shape on its own, read before the boolean changes the target.
        let tool = if req.keep && req.target.is_some() {
            let alone = ExtrudeParams { operation: Operation::NewBody, ..p.clone() };
            let r = if !req.arrangement.is_empty() { doc.preview_extrude_pieces(req.target, &[], &alone, &req.arrangement, &req.pieces) }
                else { doc.preview_extrude_many(req.target, &[], &alone) };
            r.ok().and_then(|r| r.new)
        } else { None };
        let id = if !req.arrangement.is_empty() { doc.commit_extrude_pieces(req.target, &req.targets, &p, &req.arrangement, &req.pieces) }
            else if req.sheets.is_empty() { doc.commit_extrude_many(req.target, &req.targets, &p) }
            else { doc.commit_extrude_mixed(req.target, &req.targets, &p, &req.sheets, req.sheet_dir()?) }.map_err(|e| e.to_string())?;
        // Kept only when the extrude changed a target rather than making a body of its own.
        if let Some(t) = tool { if Some(id) == req.target || req.targets.contains(&id) { doc.keep_in_last_step(t); } }
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Revolve, Loft or Sweep of drawn regions (Plasticity's commands of those names).
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FormRequest {
    /// The body to join, cut or intersect with; ignored for a new body.
    pub target: Option<BodyId>,
    /// Closed curves whose regions are the profiles; a loft takes them in this order.
    #[serde(default)]
    pub regions: Vec<CurveId>,
    /// Revolve or Sweep: a profile given whole (a face's outline) in place of the regions.
    #[serde(default)]
    pub profile: Option<Curve>,
    pub kind: FormName,
    /// Revolve: a point on the axis and its direction.
    #[serde(default)]
    pub axis_point: [f64; 3],
    #[serde(default = "up")]
    pub axis_dir: [f64; 3],
    /// Revolve: how far to turn, in radians.
    #[serde(default = "turn")]
    pub angle: f64,
    /// Revolve: walls this thick instead of a filled solid (Shift+T); zero for solid.
    #[serde(default)]
    pub thickness: f64,
    /// Sweep: the curve to follow.
    #[serde(default)]
    pub path: Option<CurveId>,
    /// Sweep Distance under 1: the part of `path` to follow, given whole in its place.
    #[serde(default)]
    pub path_curve: Option<Curve>,
    /// Sweep: the far end's turn in radians and scale.
    #[serde(default)]
    pub twist: f64,
    #[serde(default = "one")]
    pub scale: f64,
    /// New body unless Q, W, Shift+E or Shift+Q asks for a boolean.
    #[serde(default = "new_op")]
    pub op: OpChoice,
    /// T: after a boolean, keep the new shape as a body of its own too.
    #[serde(default, alias = "keepTools")]
    pub keep: bool,
    /// A live Loft or Sweep made again: the body it replaces, keeping its id (a new shape only).
    #[serde(default)]
    pub replace: Option<BodyId>,
    /// Loft and Sweep: guide curves the sides run along.
    #[serde(default)]
    pub guides: Vec<GuideRef>,
    /// Sweep: how the section follows its guide.
    #[serde(default)]
    pub method: GuideName,
    /// Sweep: whether the section turns with the path or stays parallel to itself.
    #[serde(default)]
    pub align: AlignName,
    /// Sweep: corners of the path mitred (the default) or rounded.
    #[serde(default)]
    pub corner: CornerName,
    /// Sweep's Simplify: faces of the sweep lying flat become trimmed planes.
    #[serde(default)]
    pub simplify: bool,
    /// With a face's outline as the `profile`, the face's holes, cut out of the shape.
    #[serde(default)]
    pub holes: Vec<Curve>,
    /// Revolve or Sweep of a curved face: the face itself, formed whole, in place of a profile.
    #[serde(default)]
    pub face: Option<FormFace>,
}

/// A body's face given to Revolve or Sweep whole.
#[derive(Deserialize, Debug, Clone, Copy)]
pub struct FormFace { pub body: BodyId, pub n: u32 }

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum CornerName { #[default] Mitre, Round }

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FormName { Revolve, Loft, Sweep }

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum GuideName { #[default] Point, Chord, Curve }

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum AlignName { #[default] Normal, Parallel }

fn turn() -> f64 { std::f64::consts::TAU }
fn new_op() -> OpChoice { OpChoice::New }

impl FormRequest {
    /// A curved face formed whole: how, and the operation. Twist, scale, guides, walls and the like
    /// take a region or flat face.
    fn face_form(&self, doc: &Document<Occt>) -> Result<Option<(FormFace, w3d_kernel::document::FaceForm, Operation)>, ApiError> {
        let Some(face) = self.face else { return Ok(None) };
        let how = match self.kind {
            FormName::Revolve => {
                if self.thickness.abs() > 1e-12 { return Err(String::from("walls (Shift+T) take a flat face or region; set the thickness back to 0").into()) }
                w3d_kernel::document::FaceForm::Revolve { axis_point: DVec3::from_array(self.axis_point), axis_dir: DVec3::from_array(self.axis_dir), angle: self.angle }
            }
            FormName::Sweep => {
                if self.twist.abs() > 1e-12 || (self.scale - 1.0).abs() > 1e-12 || !self.guides.is_empty() || self.align != AlignName::Normal || self.corner != CornerName::Mitre {
                    return Err(String::from("a curved face sweeps along its path only: no twist, scale, guides, Parallel or Round").into())
                }
                let path = match &self.path_curve {
                    Some(c) => c.path(),
                    None => doc.curve(self.path.ok_or_else(|| ApiError::from(String::from("pick the path to sweep along")))?).ok_or_else(|| ApiError::from(String::from("that path no longer exists")))?.path(),
                };
                w3d_kernel::document::FaceForm::Sweep { path }
            }
            FormName::Loft => return Err(String::from("Loft takes faces as its own command").into()),
        };
        let operation = match self.op {
            OpChoice::Union => Operation::Union,
            OpChoice::Difference => Operation::Difference,
            OpChoice::Intersect => Operation::Intersect,
            OpChoice::Slice => Operation::Slice,
            OpChoice::New | OpChoice::Auto => Operation::NewBody,
        };
        Ok(Some((face, how, operation)))
    }

    fn params(&self, doc: &Document<Occt>) -> Result<FormParams, ApiError> {
        let kind = match self.kind {
            FormName::Revolve => FormKindRequest::Revolve { axis_point: DVec3::from_array(self.axis_point), axis_dir: DVec3::from_array(self.axis_dir), angle: self.angle, thickness: self.thickness },
            FormName::Loft if self.guides.is_empty() => FormKindRequest::Loft,
            FormName::Loft => FormKindRequest::LoftGuided { guides: self.guides.clone() },
            FormName::Sweep => {
                let path = self.path.ok_or_else(|| ApiError::from(String::from("pick the path to sweep along")))?;
                let round = self.corner == CornerName::Round;
                if self.guides.is_empty() && self.align == AlignName::Normal && !round {
                    FormKindRequest::Sweep { path, twist: self.twist, scale: self.scale }
                } else {
                    if self.twist.abs() > 1e-12 || (self.scale - 1.0).abs() > 1e-12 { return Err(String::from("twist and scale don't go with a guide, Parallel alignment or Round corners; set them back to 0 and 1").into()) }
                    let method = match self.method { GuideName::Point => form::GuideMethod::Point, GuideName::Chord => form::GuideMethod::Chord, GuideName::Curve => form::GuideMethod::Curve };
                    let align = match self.align { AlignName::Normal => form::Alignment::Normal, AlignName::Parallel => form::Alignment::Parallel };
                    FormKindRequest::SweepGuided { path, guides: self.guides.clone(), method, align, round }
                }
            }
        };
        let operation = match self.op {
            OpChoice::Union => Operation::Union,
            OpChoice::Difference => Operation::Difference,
            OpChoice::Intersect => Operation::Intersect,
            OpChoice::Slice => Operation::Slice,
            OpChoice::New | OpChoice::Auto => Operation::NewBody,
        };
        let mut p = match &self.profile {
            Some(given) if self.kind != FormName::Loft => doc.form_params_given(given, kind, operation)?,
            _ => doc.form_params(&self.regions, kind, operation)?,
        };
        // Sweep Distance: the shortened path in place of the whole one.
        if let Some(c) = &self.path_curve {
            match &mut p.kind {
                form::FormKind::Sweep { path, .. } | form::FormKind::SweepCurve { path, .. } => *path = c.path(),
                _ => {}
            }
        }
        if self.simplify && self.kind == FormName::Sweep {
            p.kind = form::FormKind::Simplified(Box::new(p.kind));
        }
        // A face's holes, cut out of the revolved or swept face.
        if !self.holes.is_empty() && self.kind != FormName::Loft {
            let holes = self.holes.iter().map(|h| Ok((h.profile().ok_or_else(|| ApiError::from(String::from("a hole of that face does not close")))?, h.frame()))).collect::<Result<Vec<_>, ApiError>>()?;
            p.kind = form::FormKind::Holed { inner: Box::new(p.kind), holes };
        }
        Ok(p)
    }

    /// Revolve and Sweep take every selected region (closed curves), each its own shape; Loft takes
    /// them all as its sections.
    fn all_params(&self, doc: &Document<Occt>) -> Result<Vec<FormParams>, ApiError> {
        if self.kind == FormName::Loft || self.profile.is_some() || self.regions.len() < 2 { return Ok(vec![self.params(doc)?]) }
        self.regions.iter().map(|&r| FormRequest { regions: vec![r], ..self.clone() }.params(doc)).collect()
    }
}

fn preview_of(doc: &Document<Occt>, target: Option<BodyId>, result: ExtrudeResult<<Occt as Kernel>::Solid>, tool: Option<Body>) -> Result<Preview, String> {
    Ok(match result {
        ExtrudeResult::New(solid) => Preview { outcome: Outcome::New, tool: Some(match tool { Some(t) => t, None => body(&doc.kernel, 0, &solid)? }), result: None, piece: None, more: vec![], others: vec![], folded: vec![] },
        ExtrudeResult::Replace { solid, op, .. } => Preview {
            outcome: match op { BooleanOp::Union => Outcome::Join, BooleanOp::Difference => Outcome::Cut, BooleanOp::Intersection => Outcome::Intersect },
            result: Some(body(&doc.kernel, target.unwrap(), &solid)?),
            tool,
            piece: None,
            more: vec![],
            others: vec![],
            folded: vec![],
        },
        ExtrudeResult::Slice { solid, piece, .. } => Preview {
            outcome: Outcome::Slice,
            result: Some(body(&doc.kernel, target.unwrap(), &solid)?),
            piece: Some(body(&doc.kernel, doc.next_id(), &piece)?),
            tool,
            more: vec![],
            others: vec![],
            folded: vec![],
        },
    })
}

/// What a Revolve, Loft or Sweep would make. `None` means a newer request superseded it.
pub fn preview_form(m: &Model, req: FormRequest) -> Option<Result<Preview, ApiError>> {
    m.preview(move |doc| {
        if let Some((face, how, operation)) = req.face_form(doc)? {
            let target = req.target.filter(|_| operation != Operation::NewBody);
            let result = doc.preview_face_form(target, face.body, face.n, &how, operation)?;
            let tool = match &result {
                ExtrudeResult::New(_) => None,
                _ => Some(body(&doc.kernel, 0, &doc.face_form_tool(face.body, face.n, &how)?)?),
            };
            return Ok(preview_of(doc, target, result, tool)?);
        }
        let ps = req.all_params(doc)?;
        let target = req.target.filter(|_| ps[0].operation != Operation::NewBody);
        let result = match doc.preview_forms(target, &ps) {
            Err(KernelError::NoOp) => return Ok(Preview { outcome: Outcome::None, tool: None, result: None, piece: None, more: vec![], others: vec![], folded: vec![] }),
            r => r?,
        };
        let tool = match &result {
            ExtrudeResult::New(_) => None,
            ExtrudeResult::Replace { .. } | ExtrudeResult::Slice { .. } => Some(body(&doc.kernel, 0, &doc.forms_tool(&ps)?)?),
        };
        Ok(preview_of(doc, target, result, tool)?)
    })
}

/// Run a Revolve, Loft or Sweep as one undoable step.
pub fn commit_form(m: &Model, req: FormRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        if let Some(id) = req.replace {
            let ps = req.all_params(doc)?;
            let id = doc.commit_forms_replacing(id, &ps)?;
            return Ok(Committed { id, scene: bodies(doc)? });
        }
        if let Some((face, how, operation)) = req.face_form(doc)? {
            let target = req.target.filter(|_| operation != Operation::NewBody);
            let id = doc.commit_face_form_keeping(target, face.body, face.n, &how, operation, req.keep)?;
            return Ok(Committed { id, scene: bodies(doc)? });
        }
        let ps = req.all_params(doc)?;
        let target = req.target.filter(|_| ps[0].operation != Operation::NewBody);
        let id = doc.commit_forms_keeping(target, &ps, req.keep)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Offset Face: faces of one body moved along their normals.
#[derive(Deserialize, Debug, Clone)]
pub struct OffsetRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    pub distance: f64,
    /// Radians the neighbouring faces lean (A, Angle Adjacent); positive shrinks the face.
    #[serde(default)]
    pub angle: f64,
    /// Offset Face's grow mode (Tab): "moving" (the default), "fixed" or "none".
    #[serde(default)]
    pub grow: String,
}

fn grow_of(s: &str) -> w3d_kernel::Grow {
    match s {
        "fixed" => w3d_kernel::Grow::Fixed,
        "none" => w3d_kernel::Grow::None,
        _ => w3d_kernel::Grow::Moving,
    }
}

/// The body as it would be after the offset. `None` means a newer request superseded it.
pub fn preview_offset(m: &Model, req: OffsetRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_offset(req.body, &req.faces, req.distance, req.angle, grow_of(&req.grow))?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_offset(m: &Model, req: OffsetRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_offset(req.body, &req.faces, req.distance, req.angle, grow_of(&req.grow))?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// A drawn curve as the viewport gets it: its id plus the curve.
#[derive(Serialize, Debug)]
pub struct CurveOut {
    pub id: CurveId,
    #[serde(flatten)]
    pub curve: Curve,
    /// For a spline or a joined contour, points along it in its plane, which the viewport draws.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub samples: Option<Vec<[f64; 2]>>,
}

/// Points along a curve the viewport can't draw itself, in its plane: a spline, or a contour piece
/// by piece so its corners stay sharp.
fn samples(k: &Occt, curve: &Curve) -> Option<Vec<[f64; 2]>> {
    let f = curve.frame();
    let flat = |pts: Vec<glam::DVec3>| pts.iter().map(|p| { let d = *p - f.origin; [d.dot(f.x), d.dot(f.y())] }).collect::<Vec<_>>();
    match &curve.shape {
        CurveShape::Spline { .. } => Some(flat(k.sample(&curve.path(), 64).unwrap_or_default())),
        CurveShape::Contour { pieces } => {
            let mut out: Vec<[f64; 2]> = Vec::new();
            for piece in pieces {
                let part = match piece {
                    CurveShape::Polyline { points, .. } => points.clone(),
                    _ => flat(k.sample(&Curve { shape: piece.clone(), ..curve.clone() }.path(), 32).unwrap_or_default()),
                };
                out.extend(part.into_iter().skip(if out.is_empty() { 0 } else { 1 }));
            }
            Some(out)
        }
        _ => None,
    }
}

pub fn curves(m: &Model) -> Vec<CurveOut> {
    m.call(|doc| {
        doc.curve_ids().into_iter().map(|id| {
            let curve = doc.curve(id).unwrap().clone();
            let samples = samples(&doc.kernel, &curve);
            CurveOut { id, curve, samples }
        }).collect()
    })
}

#[derive(Serialize, Debug)]
pub struct AddedCurves {
    pub ids: Vec<CurveId>,
}

/// Add drawn curves, as one undoable step.
pub fn add_curves(m: &Model, curves: Vec<Curve>) -> Result<AddedCurves, ApiError> {
    m.call(move |doc| Ok(AddedCurves { ids: doc.commit_curves(curves)? }))
}

/// Join Curves (J): the curves replaced by their joined runs, as one undoable step.
pub fn join_curves(m: &Model, ids: Vec<CurveId>) -> Result<AddedCurves, ApiError> {
    m.call(move |doc| Ok(AddedCurves { ids: doc.commit_join(&ids)? }))
}

/// Curve edits: the curves `ids` replaced by `curves`, as one undoable step.
#[derive(Deserialize, Debug, Clone)]
pub struct ReplaceCurvesRequest {
    pub ids: Vec<CurveId>,
    pub curves: Vec<Curve>,
}

pub fn replace_curves(m: &Model, req: ReplaceCurvesRequest) -> Result<AddedCurves, ApiError> {
    m.call(move |doc| Ok(AddedCurves { ids: doc.commit_replace_curves(&req.ids, req.curves)? }))
}

/// Delete bodies and curves together, as one undoable step.
pub fn delete_items(m: &Model, bodies_: Vec<BodyId>, curves: Vec<CurveId>) -> Result<Vec<Body>, ApiError> {
    m.call(move |doc| { doc.commit_delete_items(&bodies_, &curves)?; Ok(bodies(doc)?) })
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BooleanRequest {
    pub target: BodyId,
    pub tools: Vec<BodyId>,
    pub op: OpChoice,
    #[serde(default)]
    pub keep_tools: bool,
    /// Region: a solid for each part of space the target and tools close off, in place of `op`.
    #[serde(default)]
    pub region: bool,
    /// Target Material and Tool Material.
    #[serde(default)]
    pub target_material: Material,
    #[serde(default)]
    pub tool_material: Material,
}

impl BooleanRequest {
    fn materials(&self) -> Materials { Materials { target: self.target_material, tool: self.tool_material } }

    /// The boolean to run, or `None` for Shift+Q's slice.
    fn op(&self) -> Result<Option<BooleanOp>, ApiError> {
        match self.op {
            OpChoice::Union | OpChoice::Auto => Ok(Some(BooleanOp::Union)),
            OpChoice::Difference => Ok(Some(BooleanOp::Difference)),
            OpChoice::Intersect => Ok(Some(BooleanOp::Intersection)),
            OpChoice::Slice => Ok(None),
            OpChoice::New => Err(String::from("a boolean needs union, difference, intersect or slice").into()),
        }
    }
}

/// The target after a boolean, and for a slice the pieces cut off it.
#[derive(Serialize, Debug)]
pub struct BooleanPreview {
    #[serde(flatten)]
    pub body: Body,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pieces: Vec<Body>,
}

/// The target as it would be after the boolean. `None` means a newer request superseded it.
pub fn preview_boolean(m: &Model, req: BooleanRequest) -> Option<Result<BooleanPreview, ApiError>> {
    m.preview(move |doc| {
        if req.region {
            let regions = doc.preview_boolean_region(req.target, &req.tools)?;
            let pieces = regions[1..].iter().map(|p| body(&doc.kernel, 0, p)).collect::<Result<_, _>>()?;
            return Ok(BooleanPreview { body: body(&doc.kernel, req.target, &regions[0])?, pieces });
        }
        match req.op()? {
            Some(op) => {
                let t = doc.preview_boolean_as(req.target, &req.tools, op, req.materials())?;
                Ok(BooleanPreview { body: body(&doc.kernel, req.target, &t.solid)?, pieces: vec![] })
            }
            None => {
                let (rest, pieces) = doc.preview_boolean_slice_as(req.target, &req.tools, req.materials())?;
                let pieces = pieces.iter().map(|p| body(&doc.kernel, 0, p)).collect::<Result<_, _>>()?;
                Ok(BooleanPreview { body: body(&doc.kernel, req.target, &rest.solid)?, pieces })
            }
        }
    })
}

/// Plasticity's Boolean, as one undoable step: the target changes and the tools go unless kept. A
/// slice also adds the pieces as new bodies.
pub fn commit_boolean(m: &Model, req: BooleanRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        if req.region {
            doc.commit_boolean_region(req.target, &req.tools, req.keep_tools)?;
            return Ok(Committed { id: req.target, scene: bodies(doc)? });
        }
        match req.op()? {
            Some(op) => { doc.commit_boolean_as(req.target, &req.tools, op, req.keep_tools, req.materials())?; }
            None => { doc.commit_boolean_slice_as(req.target, &req.tools, req.keep_tools, req.materials())?; }
        }
        Ok(Committed { id: req.target, scene: bodies(doc)? })
    })
}

pub fn undo(m: &Model) -> Result<Vec<Body>, String> {
    m.call(|doc| { doc.undo(); bodies(doc) })
}

pub fn redo(m: &Model) -> Result<Vec<Body>, String> {
    m.call(|doc| { doc.redo(); bodies(doc) })
}

/// A mirrored instance's plane: its master is reflected in it before it is placed.
#[derive(Deserialize, Debug, Clone)]
pub struct MirrorPlane {
    pub origin: [f64; 3],
    pub normal: [f64; 3],
}

/// Body `solid` where an instance stands: reflected in `mirror`, then moved by `motion`.
fn placed_solid(doc: &Document<Occt>, solid: &<Occt as Kernel>::Solid, motion: Option<&MotionRequest>, mirror: Option<&MirrorPlane>) -> Result<<Occt as Kernel>::Solid, ApiError> {
    let mirrored = match mirror { Some(p) => Some(doc.kernel.mirror(solid, DVec3::from(p.origin), DVec3::from(p.normal))?), None => None };
    let motion = match motion { Some(r) => r.motion()?, None => Motion::translation(DVec3::ZERO) };
    Ok(match mirrored {
        Some(m) if motion.is_identity() => m,
        Some(m) => doc.kernel.transform(&m, &motion),
        None => doc.kernel.transform(solid, &motion),
    })
}

/// Body `id` written as STEP, IGES, or .3dm (by the extension); with `motion` (and `mirror`), where an
/// instance of it stands rather than where it is.
pub fn export_step(m: &Model, id: BodyId, path: PathBuf, motion: Option<MotionRequest>, mirror: Option<MirrorPlane>) -> Result<(), String> {
    m.call(move |doc| {
        let solid = doc.get(id).ok_or("no such body")?;
        let placed = if motion.is_some() || mirror.is_some() { Some(placed_solid(doc, solid, motion.as_ref(), mirror.as_ref()).map_err(|e| e.message)?) } else { None };
        let solid = placed.as_ref().unwrap_or(solid);
        if is_iges(&path) { doc.kernel.write_iges(solid, &path) } else if is_3dm(&path) { doc.kernel.write_3dm(solid, &path) } else { doc.kernel.write_step(solid, &path) }.map_err(|e| e.to_string())
    })
}

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BlendKind { Fillet, Chamfer }

#[derive(Deserialize, Debug, Clone)]
pub struct BlendRequest {
    pub body: BodyId,
    /// Edge numbers, as indices into the body's `edges`.
    pub edges: Vec<u32>,
    /// Radius or distance, in millimetres.
    pub size: f64,
    pub kind: BlendKind,
    /// Chamfer angle from each edge's first face, in radians; π/4 (the default) is equal distances.
    #[serde(default = "equal")]
    pub angle: f64,
    /// Variable points of a fillet: radius `size` × scale at a point on one of the edges.
    #[serde(default)]
    pub variable: Vec<VariableIn>,
    /// Plasticity's fillet Shape: "round" (the default), "chordal", "conic", "g2" or "full";
    /// for a chamfer "apex" (the distance is the throat) or anything else for Offset.
    #[serde(default)]
    pub shape: String,
    /// The Conic shape's rho, or how far the G2 shape reaches toward the corner.
    #[serde(default = "half")]
    pub tension: f64,
    /// Limit points (L): none, or two points on the edges between which the round runs.
    #[serde(default)]
    pub limits: Vec<[f64; 3]>,
    /// Y-blend Attempt: where three or more rounds meet at a corner the kernel can't close, try
    /// corner patches instead of failing.
    #[serde(default)]
    pub yblend: bool,
}

fn half() -> f64 { 0.5 }

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct VariableIn {
    pub edge: u32,
    pub point: [f64; 3],
    pub scale: f64,
}

fn equal() -> f64 { w3d_kernel::blend::EQUAL }

impl BlendRequest {
    fn params(&self) -> BlendParams {
        BlendParams {
            edges: self.edges.clone(),
            size: self.size,
            kind: if self.kind == BlendKind::Chamfer { Blend::Chamfer } else { Blend::Fillet },
            angle: self.angle,
            variable: self.variable.iter().map(|v| w3d_kernel::blend::VariablePoint { edge: v.edge, point: v.point.into(), scale: v.scale }).collect(),
            shape: match self.shape.as_str() {
                "chordal" => FilletShape::Chordal,
                "conic" => FilletShape::Conic,
                "g2" => FilletShape::G2,
                "full" => FilletShape::Full,
                "apex" => FilletShape::Apex,
                _ => FilletShape::Round,
            },
            tension: self.tension,
            limits: self.limits.iter().map(|&p| p.into()).collect(),
            yblend: self.yblend,
        }
    }
}

/// The body as it would be after the fillet or chamfer. `None` means a newer request superseded it.
pub fn preview_blend(m: &Model, req: BlendRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_blend(req.body, &req.params())?;
        let shown = body(&doc.kernel, req.body, &solid)?;
        // Kept so the seams of the preview can be measured (`preview` in the edge requests).
        doc.ghosts.insert(req.body, solid);
        Ok(shown)
    })
}

pub fn commit_blend(m: &Model, req: BlendRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_blend(req.body, &req.params())?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Start over with the startup scene, or the seed cube.
pub fn new_document(m: &Model, startup: Option<PathBuf>) -> Result<Vec<Body>, String> {
    m.call(move |doc| { fresh(doc, startup.as_deref()); bodies(doc) })
}

/// The app's own state saved with the document (groups, locks, materials), or null.
pub fn app_state(m: &Model) -> Result<Option<serde_json::Value>, String> {
    Ok(m.call(|doc| doc.app_state.clone()))
}

pub fn set_app_state(m: &Model, state: Option<serde_json::Value>) -> Result<(), String> {
    m.call(move |doc| doc.app_state = state);
    Ok(())
}

pub fn save(m: &Model, path: PathBuf) -> Result<(), String> {
    m.call(move |doc| file::save(doc, &path).map_err(|e| e.to_string()))
}

/// Replace the document with a saved one. History starts empty.
pub fn open(m: &Model, path: PathBuf) -> Result<Vec<Body>, String> {
    m.call(move |doc| { file::open(doc, &path).map_err(|e| e.to_string())?; bodies(doc) })
}

/// What File > Recent Files put into the session from another .w3d: the new bodies and curves.
#[derive(Serialize, Debug)]
pub struct Appended {
    pub ids: Vec<BodyId>,
    pub curves: Vec<CurveId>,
    pub scene: Vec<Body>,
}

/// Add a saved document's bodies and curves to this one, as one undoable step.
pub fn append(m: &Model, path: PathBuf) -> Result<Appended, String> {
    m.call(move |doc| {
        let (ids, curves) = file::append_from(doc, &path).map_err(|e| e.to_string())?;
        Ok(Appended { ids, curves, scene: bodies(doc)? })
    })
}

/// Add the STEP file's geometry as one new body, as an undoable step.
/// Whether a path names an IGES file; anything else is read and written as STEP.
fn is_iges(path: &std::path::Path) -> bool {
    matches!(path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("igs" | "iges"))
}

/// Whether a path names a Rhino .3dm file.
fn is_3dm(path: &std::path::Path) -> bool {
    matches!(path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("3dm"))
}

/// Whether a path names an ACIS text or binary file.
fn is_sat(path: &std::path::Path) -> bool {
    matches!(path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("sat" | "sab"))
}

/// Import a STEP, IGES, .3dm or ACIS file (by its extension) as a new body.
pub fn import_step(m: &Model, path: PathBuf) -> Result<Committed, String> {
    m.call(move |doc| {
        let solid = if is_iges(&path) { doc.kernel.read_iges(&path) } else if is_3dm(&path) { doc.kernel.read_3dm(&path) } else if is_sat(&path) { doc.kernel.read_sat(&path) } else { doc.kernel.read_step(&path) }.map_err(|e| e.to_string())?;
        let id = doc.add(solid);
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

#[derive(Serialize, Debug)]
pub struct Imported {
    /// The first body made.
    pub id: BodyId,
    /// Every body made, in the file's order.
    pub ids: Vec<BodyId>,
    pub scene: Vec<Body>,
}

/// File › Import of a STEP, IGES, .3dm or ACIS file (by its extension), as one undoable step.
/// Each solid and each free sheet of a STEP file becomes a body; the other types come in as one body.
pub fn import_file(m: &Model, path: PathBuf) -> Result<Imported, String> {
    m.call(move |doc| {
        let whole = is_iges(&path) || is_3dm(&path) || is_sat(&path);
        let solid = if is_iges(&path) { doc.kernel.read_iges(&path) } else if is_3dm(&path) { doc.kernel.read_3dm(&path) } else if is_sat(&path) { doc.kernel.read_sat(&path) } else { doc.kernel.read_step(&path) }.map_err(|e| e.to_string())?;
        let ids = if whole { vec![doc.add(solid)] } else { doc.add_pieces(solid) };
        Ok(Imported { id: ids[0], ids, scene: bodies(doc)? })
    })
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MotionRequest {
    #[serde(default)]
    pub bodies: Vec<BodyId>,
    /// Moved by this much after the turn, in millimetres.
    #[serde(default)]
    pub offset: [f64; 3],
    /// Scaled by `scale`, then turned by `angle` radians about `axis`, both about `pivot`.
    #[serde(default)]
    pub pivot: [f64; 3],
    #[serde(default = "up")]
    pub axis: [f64; 3],
    #[serde(default)]
    pub angle: f64,
    #[serde(default = "one")]
    pub scale: f64,
}

fn up() -> [f64; 3] { [0.0, 1.0, 0.0] }
fn one() -> f64 { 1.0 }

impl MotionRequest {
    fn motion(&self) -> Result<Motion, ApiError> {
        let axis = DVec3::from_array(self.axis);
        let all = self.offset.iter().chain(&self.pivot).chain(&self.axis).chain([&self.angle, &self.scale]);
        if all.into_iter().any(|v| !v.is_finite()) || (self.angle != 0.0 && axis.length() < 1e-9) {
            return Err(String::from("the move, turn or scale is not a valid number").into());
        }
        Ok(Motion { offset: DVec3::from_array(self.offset), pivot: DVec3::from_array(self.pivot), axis, angle: self.angle, scale: self.scale })
    }
}

/// Move, turn or scale bodies, as one undoable step. The viewport previews this itself, since it
/// needs no geometry work; the bodies' faces and edges keep their refs.
pub fn commit_motion(m: &Model, req: MotionRequest) -> Result<Committed, ApiError> {
    let motion = req.motion()?;
    m.call(move |doc| {
        doc.commit_motion(&req.bodies, &motion)?;
        Ok(Committed { id: req.bodies[0], scene: bodies(doc)? })
    })
}

/// Plasticity's Scale along X, Y or Z: bodies stretched about `pivot` by `matrix` (3 × 3, column
/// by column), then moved by `offset`, as one undoable step.
#[derive(Deserialize, Debug)]
pub struct StretchRequest {
    pub bodies: Vec<BodyId>,
    pub pivot: [f64; 3],
    pub matrix: [f64; 9],
    #[serde(default)]
    pub offset: [f64; 3],
}

pub fn commit_stretch(m: &Model, req: StretchRequest) -> Result<Committed, ApiError> {
    if req.pivot.iter().chain(&req.matrix).chain(&req.offset).any(|v| !v.is_finite()) {
        return Err(String::from("the scale is not a valid number").into());
    }
    m.call(move |doc| {
        let first = *req.bodies.first().ok_or(KernelError::Invalid("select something to scale"))?;
        doc.commit_stretch(&req.bodies, DVec3::from_array(req.pivot), glam::DMat3::from_cols_array(&req.matrix), DVec3::from_array(req.offset))?;
        Ok(Committed { id: first, scene: bodies(doc)? })
    })
}

/// Delete bodies, as one undoable step.
pub fn delete_bodies(m: &Model, ids: Vec<BodyId>) -> Result<Vec<Body>, ApiError> {
    m.call(move |doc| { doc.commit_delete(&ids)?; Ok(bodies(doc)?) })
}

/// A live result made again: body `into` takes body `from`'s shape and `from` goes (one undo step).
#[derive(Deserialize, Debug, Clone)]
pub struct AdoptRequest {
    pub into: BodyId,
    pub from: BodyId,
}

pub fn adopt_body(m: &Model, req: AdoptRequest) -> Result<Vec<Body>, ApiError> {
    m.call(move |doc| { doc.adopt_body(req.into, req.from)?; Ok(bodies(doc)?) })
}

#[derive(Serialize, Debug)]
pub struct Duplicated {
    pub ids: Vec<BodyId>,
    pub scene: Vec<Body>,
}

/// Copy bodies in place, as one undoable step.
pub fn duplicate_bodies(m: &Model, ids: Vec<BodyId>) -> Result<Duplicated, ApiError> {
    m.call(move |doc| { let ids = doc.commit_duplicate(&ids)?; Ok(Duplicated { ids, scene: bodies(doc)? }) })
}

// --- Round 6: Box, Cylinder, Sphere, Shell, Mirror and arrays -------------------------------------
// The requests mirror web/src/app/LocalBackend.js, so the shared UI sends the same JSON to both.

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct FrameIn {
    pub origin: [f64; 3],
    pub x: [f64; 3],
    pub normal: [f64; 3],
}

impl FrameIn {
    fn frame(&self) -> Result<Frame, ApiError> {
        let (o, x, n) = (DVec3::from_array(self.origin), DVec3::from_array(self.x), DVec3::from_array(self.normal));
        if !(o.is_finite() && x.is_finite() && n.is_finite()) || x.cross(n).length() < 1e-9 {
            return Err(KernelError::Invalid("the construction plane is not valid").into());
        }
        Ok(Frame::new(o, x, n))
    }
}

/// Plasticity's Box, Cylinder or Sphere.
#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PrimitiveShape {
    Box { frame: FrameIn, width: f64, depth: f64, height: f64 },
    Cylinder { frame: FrameIn, radius: f64, height: f64 },
    Sphere { center: [f64; 3], radius: f64 },
}

/// A primitive and what to do with the body it was drawn on: Q, W, Shift+E, Shift+Q or B (new).
#[derive(Deserialize, Debug, Clone)]
pub struct PrimitiveRequest {
    #[serde(flatten)]
    pub shape: PrimitiveShape,
    #[serde(default)]
    pub target: Option<BodyId>,
    #[serde(default = "primitive_new_op")]
    pub op: OpChoice,
    /// T: the primitive stays as a body of its own after combining.
    #[serde(default)]
    pub keep: bool,
}

fn primitive_new_op() -> OpChoice { OpChoice::New }

impl PrimitiveRequest {
    fn primitive(&self) -> Result<Primitive, ApiError> {
        Ok(match self.shape {
            PrimitiveShape::Box { frame, width, depth, height } => Primitive::Box { frame: frame.frame()?, width, depth, height },
            PrimitiveShape::Cylinder { frame, radius, height } => Primitive::Cylinder { frame: frame.frame()?, radius, height },
            PrimitiveShape::Sphere { center, radius } => Primitive::Sphere { center: DVec3::from_array(center), radius },
        })
    }
    fn operation(&self) -> Operation {
        match self.op {
            OpChoice::Union => Operation::Union,
            OpChoice::Difference => Operation::Difference,
            OpChoice::Intersect => Operation::Intersect,
            OpChoice::Slice => Operation::Slice,
            OpChoice::New | OpChoice::Auto => Operation::NewBody,
        }
    }
}

/// What the primitive would make or change; nothing changes. `None` means a newer request came first.
pub fn preview_primitive(m: &Model, req: PrimitiveRequest) -> Option<Result<Preview, ApiError>> {
    m.preview(move |doc| {
        let p = req.primitive()?;
        let tool = Some(body(&doc.kernel, 0, &w3d_kernel::solids::primitive(&doc.kernel, &p)?)?);
        let target = req.target.filter(|_| req.operation() != Operation::NewBody);
        let result = doc.preview_primitive(&p, target, req.operation())?;
        Ok(preview_of(doc, target, result, tool)?)
    })
}

pub fn commit_primitive(m: &Model, req: PrimitiveRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let target = req.target.filter(|_| req.operation() != Operation::NewBody);
        let id = match target {
            Some(t) if req.keep => doc.commit_primitive_keeping(&req.primitive()?, t, req.operation())?.0,
            _ => doc.commit_primitive(&req.primitive()?, target, req.operation())?,
        };
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Shell: hollow one body, open at the given faces.
#[derive(Deserialize, Debug, Clone)]
pub struct ShellRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    pub thickness: f64,
}

pub fn preview_shell(m: &Model, req: ShellRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_shell(req.body, &req.faces, req.thickness)?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_shell(m: &Model, req: ShellRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_shell(req.body, &req.faces, req.thickness)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Mirror bodies in the plane through `origin` with normal `normal`; `join` fuses each copy into its body.
#[derive(Deserialize, Debug, Clone)]
pub struct MirrorRequest {
    pub bodies: Vec<BodyId>,
    pub origin: [f64; 3],
    pub normal: [f64; 3],
    #[serde(default)]
    pub join: bool,
    /// Cut down mirror plane: each body first cut to its half behind the plane.
    #[serde(default)]
    pub cut: bool,
}

/// The copies, drawn as phantoms; nothing changes.
pub fn preview_mirror(m: &Model, req: MirrorRequest) -> Option<Result<Vec<Body>, ApiError>> {
    m.preview(move |doc| {
        let (o, n) = (DVec3::from_array(req.origin), DVec3::from_array(req.normal));
        let copies = if req.cut { doc.preview_mirror_cut(&req.bodies, o, n)? } else { doc.preview_mirror(&req.bodies, o, n)? };
        Ok(copies.iter().map(|s| body(&doc.kernel, 0, s)).collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn commit_mirror(m: &Model, req: MirrorRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let (o, n) = (DVec3::from_array(req.origin), DVec3::from_array(req.normal));
        let ids = if req.cut { doc.commit_mirror_cut(&req.bodies, o, n, req.join)? } else { doc.commit_mirror(&req.bodies, o, n, req.join)? };
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ArraySpecIn {
    Rectangular { steps: [[f64; 3]; 3], counts: [u32; 3] },
    /// `angle` in radians.
    Radial { pivot: [f64; 3], axis: [f64; 3], angle: f64, count: u32 },
    /// Curve Array: each copy turned `angle` radians about `axis` through `pivot`, then moved by `offset`.
    Motions { motions: Vec<ArrayMotionIn> },
}

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct ArrayMotionIn {
    pub offset: [f64; 3],
    pub pivot: [f64; 3],
    pub axis: [f64; 3],
    pub angle: f64,
    /// Curve Array's Scale: the copy's size (1 when left out).
    #[serde(default = "one")]
    pub scale: f64,
}

impl From<ArraySpecIn> for ArraySpec {
    fn from(s: ArraySpecIn) -> Self {
        match s {
            ArraySpecIn::Rectangular { steps, counts } => ArraySpec::Rectangular { steps: steps.map(DVec3::from_array), counts },
            ArraySpecIn::Radial { pivot, axis, angle, count } => ArraySpec::Radial { pivot: DVec3::from_array(pivot), axis: DVec3::from_array(axis), angle, count },
            ArraySpecIn::Motions { motions } => ArraySpec::Motions(motions.into_iter().map(|m| Motion {
                offset: DVec3::from_array(m.offset), pivot: DVec3::from_array(m.pivot), axis: DVec3::from_array(m.axis), angle: m.angle, scale: m.scale,
            }).collect()),
        }
    }
}

/// Rectangular or Radial Array of bodies; `join` fuses the copies into each body.
#[derive(Deserialize, Debug, Clone)]
pub struct ArrayRequest {
    pub bodies: Vec<BodyId>,
    pub spec: ArraySpecIn,
    #[serde(default)]
    pub join: bool,
}

pub fn preview_array(m: &Model, req: ArrayRequest) -> Option<Result<Vec<Body>, ApiError>> {
    m.preview(move |doc| {
        let copies = doc.preview_array(&req.bodies, &req.spec.into())?;
        Ok(copies.iter().map(|s| body(&doc.kernel, 0, s)).collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn commit_array(m: &Model, req: ArrayRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = doc.commit_array(&req.bodies, &req.spec.into(), req.join)?;
        if ids.is_empty() { return Err(KernelError::NoOp.into()) }
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Remove Face: delete faces of one body and close the gap.
#[derive(Deserialize, Debug, Clone)]
pub struct RemoveFacesRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
}

pub fn preview_remove_faces(m: &Model, req: RemoveFacesRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_remove_faces(req.body, &req.faces)?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

/// Plasticity's Delete Redundant Topology on the bodies.
#[derive(Deserialize, Debug, Clone)]
pub struct UnifyRequest {
    pub bodies: Vec<BodyId>,
    /// Dissolve (Backspace): only these edges of the first body go, the faces either side merged.
    #[serde(default)]
    pub edges: Vec<u32>,
}

#[derive(Serialize, Debug)]
pub struct Unified {
    pub faces: usize,
    pub edges: usize,
    pub scene: Vec<Body>,
}

#[derive(Serialize, Debug)]
pub struct BoundaryEdges {
    pub body: BodyId,
    pub edges: Vec<u32>,
}

pub fn commit_reverse_sheets(m: &Model, req: UnifyRequest) -> Result<Vec<Body>, ApiError> {
    m.call(move |doc| {
        doc.commit_reverse_sheets(&req.bodies)?;
        Ok(bodies(doc)?)
    })
}

pub fn boundary_edges(m: &Model, req: UnifyRequest) -> Result<Vec<BoundaryEdges>, ApiError> {
    m.call(move |doc| {
        Ok(doc.boundary_edges(&req.bodies)?.into_iter().map(|(body, edges)| BoundaryEdges { body, edges }).collect())
    })
}

/// Remove Fillets: the fillet faces of a body, or the fillet chains holding `faces`.
pub fn fillet_faces(m: &Model, req: RemoveFacesRequest) -> Result<Vec<u32>, ApiError> {
    m.call(move |doc| Ok(doc.fillet_faces(req.body, &req.faces)?))
}

pub fn commit_unify(m: &Model, req: UnifyRequest) -> Result<Unified, ApiError> {
    m.call(move |doc| {
        // Dissolve: only across the picked edges of the one body.
        if !req.edges.is_empty() {
            let body = *req.bodies.first().ok_or_else(|| ApiError::from("select the edges to dissolve".to_string()))?;
            let faces = doc.commit_dissolve_edges(body, &req.edges)?;
            return Ok(Unified { faces, edges: req.edges.len(), scene: bodies(doc)? });
        }
        let (faces, edges) = doc.commit_unify(&req.bodies)?;
        Ok(Unified { faces, edges, scene: bodies(doc)? })
    })
}

pub fn commit_remove_faces(m: &Model, req: RemoveFacesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_remove_faces(req.body, &req.faces)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Dimension on a fillet: the fillet faces of one body made again at `radius`.
#[derive(Deserialize, Debug, Clone)]
pub struct RefilletRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    pub radius: f64,
}

pub fn preview_refillet(m: &Model, req: RefilletRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_refillet(req.body, &req.faces, req.radius)?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_refillet(m: &Model, req: RefilletRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_refillet(req.body, &req.faces, req.radius)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// A body's triangles for export, at `tolerance` mm from the true surface and `angle` radians
/// between neighbouring normals; `inflect` halves both on bodies whose curvature reverses.
#[derive(Serialize, Debug)]
pub struct MeshOut {
    pub id: BodyId,
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
}

pub fn mesh_bodies(m: &Model, ids: Vec<BodyId>, tolerance: f64, angle: f64, inflect: bool) -> Result<Vec<MeshOut>, ApiError> {
    mesh_bodies_with(m, ids, MeshSettings { tolerance, angle, edge_tolerance: tolerance, edge_angle: angle, inflect, radial: false })
}

/// Export Mesh's settings (Plasticity's Export OBJ): the face plane and angle tolerances, the
/// edge plane and angle tolerances (mm and radians), Inflect, and Simplify Radial Surfaces
/// (cylinders and cones as strips along their rulings).
#[derive(Debug, Clone, Copy)]
pub struct MeshSettings {
    pub tolerance: f64,
    pub angle: f64,
    pub edge_tolerance: f64,
    pub edge_angle: f64,
    pub inflect: bool,
    pub radial: bool,
}

pub fn mesh_bodies_with(m: &Model, ids: Vec<BodyId>, s: MeshSettings) -> Result<Vec<MeshOut>, ApiError> {
    let MeshSettings { tolerance, angle, edge_tolerance, edge_angle, inflect, radial } = s;
    if [tolerance, angle, edge_tolerance, edge_angle].iter().any(|v| !(*v > 0.0) || !v.is_finite()) {
        return Err(KernelError::Invalid("the tolerances and angles must be greater than zero").into())
    }
    m.call(move |doc| {
        ids.iter().map(|&id| {
            let solid = doc.get(id).ok_or(KernelError::Invalid("that body no longer exists"))?;
            let f = if inflect && doc.kernel.has_inflection(solid) { 0.5 } else { 1.0 };
            // On a copy, so the display facets stay as they are and a coarser export is coarser.
            let t = doc.kernel.refacet(solid, [edge_tolerance * f, edge_angle * f, tolerance * f, angle * f, 0.0, if radial { 1.0 } else { 0.0 }])?;
            Ok(MeshOut { id, positions: t.positions.iter().flatten().map(|&c| c as f32).collect(), indices: t.indices })
        }).collect()
    })
}

/// Plasticity's SVG and DXF export: the hidden-line drawing of `bodies` seen from the camera.
#[derive(Deserialize, Debug, Clone)]
pub struct DrawingRequest {
    pub bodies: Vec<BodyId>,
    /// Instances to draw too: each a body drawn where `motion` takes it.
    #[serde(default)]
    pub placed: Vec<PlacedBody>,
    pub origin: [f64; 3],
    /// From the scene toward the viewer.
    pub toward: [f64; 3],
    /// The drawing's x: the camera's right.
    pub x: [f64; 3],
    pub deflection: f64,
}

/// An instance in a drawing: body `body` where `motion` takes it.
#[derive(Deserialize, Debug, Clone)]
pub struct PlacedBody {
    pub body: BodyId,
    pub motion: MotionRequest,
    #[serde(default)]
    pub mirror: Option<MirrorPlane>,
}

/// A drawn line in the drawing's x, y: [x0, y0, x1, y1, ...].
#[derive(Serialize, Debug, Clone)]
pub struct DrawnLineOut {
    pub hidden: bool,
    pub points: Vec<f64>,
}

pub fn hidden_lines(m: &Model, req: DrawingRequest) -> Result<Vec<DrawnLineOut>, ApiError> {
    if !(req.deflection > 0.0) || !req.deflection.is_finite() { return Err(KernelError::Invalid("the tolerance must be greater than zero").into()) }
    if req.bodies.is_empty() && req.placed.is_empty() { return Err(KernelError::Invalid("nothing to draw").into()) }
    m.call(move |doc| {
        let placed = req.placed.iter().map(|p| {
            let s = doc.get(p.body).ok_or(KernelError::Invalid("an instance's master no longer exists"))?;
            placed_solid(doc, s, Some(&p.motion), p.mirror.as_ref())
        }).collect::<Result<Vec<_>, ApiError>>()?;
        let mut solids = req.bodies.iter().map(|&id| doc.get(id).ok_or(KernelError::Invalid("that body no longer exists"))).collect::<Result<Vec<_>, _>>()?;
        solids.extend(placed.iter());
        let lines = doc.kernel.hidden_lines(&solids, DVec3::from(req.origin), DVec3::from(req.toward), DVec3::from(req.x), req.deflection)?;
        Ok(lines.into_iter().map(|l| DrawnLineOut { hidden: l.hidden, points: l.points.into_iter().flatten().collect() }).collect())
    })
}

/// Write an exported mesh or drawing the viewport made, to a path the user chose in the save dialog.
/// Only those formats, so this can't be turned into writing anything anywhere.
pub fn write_export(path: PathBuf, data: Vec<u8>) -> Result<(), ApiError> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("obj" | "stl" | "glb" | "3mf" | "svg" | "dxf")) { return Err(KernelError::Invalid("exports are .obj, .stl, .glb, .3mf, .svg or .dxf files").into()) }
    std::fs::write(&path, data).map_err(|e| ApiError::from(e.to_string()))
}

/// Plasticity's Cut: bodies split by curves drawn across them.
#[derive(Deserialize, Debug, Clone)]
pub struct CutRequest {
    pub bodies: Vec<BodyId>,
    #[serde(default)]
    pub curves: Vec<CurveId>,
    /// Faces, a plane or bodies to cut with beside the curves.
    #[serde(default)]
    pub tools: Tools,
}

/// Every piece the cut would make, the kept ones with their body's id; nothing changes.
pub fn preview_cut(m: &Model, req: CutRequest) -> Option<Result<Vec<Body>, ApiError>> {
    m.preview(move |doc| {
        let mut out = Vec::new();
        for (id, piece, rest) in doc.preview_cut(&req.bodies, &req.curves, &req.tools)? {
            out.push(body(&doc.kernel, id, &piece.solid)?);
            for s in &rest { out.push(body(&doc.kernel, 0, s)?); }
        }
        Ok(out)
    })
}

pub fn commit_cut(m: &Model, req: CutRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = doc.commit_cut(&req.bodies, &req.curves, &req.tools)?;
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Live Trim's remake: sheet `body` made whole and cut where the cutters are now, the piece
/// nearest `keepAt` kept under the sheet's id.
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RetrimRequest {
    pub body: BodyId,
    #[serde(default)]
    pub curves: Vec<CurveId>,
    #[serde(default)]
    pub tools: Tools,
    pub keep_at: [f64; 3],
}

pub fn commit_retrim(m: &Model, req: RetrimRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_retrim(req.body, &req.curves, &req.tools, DVec3::from(req.keep_at))?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Imprint: curves projected onto a body's faces (all of them when `faces` is empty)
/// and the faces split there. `consume` deletes the curves too (the knife, K).
#[derive(Deserialize, Debug, Clone)]
pub struct ImprintRequest {
    pub body: BodyId,
    #[serde(default)]
    pub faces: Vec<u32>,
    #[serde(default)]
    pub curves: Vec<CurveId>,
    /// Other bodies to imprint (their intersection with the faces).
    #[serde(default)]
    pub tools: Tools,
    #[serde(default)]
    pub consume: bool,
    /// Imprint Curve Body's options; without them curves sweep both ways along their normals.
    #[serde(default)]
    pub projection: Option<Projection>,
}

pub fn preview_imprint(m: &Model, req: ImprintRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let t = doc.preview_imprint_with(req.body, &req.faces, &req.curves, &req.tools, req.projection.as_ref())?;
        Ok(body(&doc.kernel, req.body, &t.solid)?)
    })
}

pub fn commit_imprint(m: &Model, req: ImprintRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_imprint_with(req.body, &req.faces, &req.curves, &req.tools, req.consume, req.projection.as_ref())?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Offset Edge on curved faces or across several faces: `edges` moved `distance`
/// across the faces on `side` (0 or 1, 2 for both) and imprinted there.
#[derive(Deserialize, Debug, Clone)]
pub struct OffsetEdgesRequest {
    pub body: BodyId,
    pub edges: Vec<u32>,
    pub distance: f64,
    #[serde(default)]
    pub side: u32,
    /// The side without this face instead (the curved side of an edge on a flat face).
    #[serde(default)]
    pub away: Option<u32>,
    /// More runs offset with these at once (Offset Face Loop on several curved faces).
    #[serde(default)]
    pub more: Vec<OffsetEdgeRun>,
}

/// One more run of edges for an Offset Edge request, with the face it keeps away from.
#[derive(Deserialize, Debug, Clone)]
pub struct OffsetEdgeRun {
    pub edges: Vec<u32>,
    #[serde(default)]
    pub away: Option<u32>,
}

impl OffsetEdgesRequest {
    fn groups(&self) -> Vec<(Vec<u32>, u32, Option<u32>)> {
        std::iter::once((self.edges.clone(), self.side, self.away)).chain(self.more.iter().map(|r| (r.edges.clone(), 0, r.away))).collect()
    }
}

pub fn preview_offset_edges(m: &Model, req: OffsetEdgesRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let t = doc.preview_offset_edge_groups(req.body, &req.groups(), req.distance)?;
        Ok(body(&doc.kernel, req.body, &t.solid)?)
    })
}

pub fn commit_offset_edges(m: &Model, req: OffsetEdgesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_offset_edge_groups(req.body, &req.groups(), req.distance)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Isoparam: `face` of `body` split along u (`u`) or v at `params` (0 to 1 across the
/// face), or through `point` when there are none; `subdivide` splits its control surface too.
#[derive(Deserialize, Debug, Clone)]
pub struct IsoparamSplitRequest {
    pub body: BodyId,
    pub face: u32,
    pub u: bool,
    #[serde(default)]
    pub point: [f64; 3],
    #[serde(default)]
    pub params: Vec<f64>,
    #[serde(default)]
    pub subdivide: bool,
}

pub fn preview_isoparam_split(m: &Model, req: IsoparamSplitRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let t = doc.preview_isoparam_split(req.body, req.face, req.u, DVec3::from(req.point), &req.params, req.subdivide)?;
        Ok(body(&doc.kernel, req.body, &t.solid)?)
    })
}

pub fn commit_isoparam_split(m: &Model, req: IsoparamSplitRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_isoparam_split(req.body, req.face, req.u, DVec3::from(req.point), &req.params, req.subdivide)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Bridge Surface: a sheet from one body edge to another, tangent to their faces.
#[derive(Deserialize, Debug, Clone)]
pub struct BridgeSurfaceRequest {
    pub a: PatchEdge,
    pub b: PatchEdge,
    #[serde(default = "one")]
    pub tension: f64,
    /// A live bridge made again: the body it replaces, keeping its id.
    #[serde(default)]
    pub replace: Option<BodyId>,
}

pub fn preview_bridge_surface(m: &Model, req: BridgeSurfaceRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let sheet = doc.preview_bridge_surface((req.a.body, req.a.edge), (req.b.body, req.b.edge), req.tension)?;
        Ok(body(&doc.kernel, 0, &sheet)?)
    })
}

pub fn commit_bridge_surface(m: &Model, req: BridgeSurfaceRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let (a, b) = ((req.a.body, req.a.edge), (req.b.body, req.b.edge));
        let id = match req.replace {
            Some(id) => doc.commit_bridge_surface_replacing(id, a, b, req.tension)?,
            None => doc.commit_bridge_surface(a, b, req.tension)?,
        };
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Bridge Surface between two crossing sheets: Width, Shape ('g2' or 'chamfer'),
/// Trim walls ('both', 'short', 'long', 'none') and Sense 1 and 2.
#[derive(Deserialize, Debug, Clone)]
pub struct SheetBridgeRequest {
    pub a: BodyId,
    pub b: BodyId,
    pub width: f64,
    #[serde(default)]
    pub shape: String,
    #[serde(default)]
    pub trim: String,
    #[serde(default)]
    pub sense: [bool; 2],
    /// The bridge body made before, which keeps its id (a live link's remake).
    #[serde(default)]
    pub replace: Option<BodyId>,
}

/// A committed sheet bridge: the shown body, the bridge's own body where it stands alone, and the scene.
#[derive(Serialize, Debug)]
pub struct SheetBridged {
    pub id: BodyId,
    pub bridge: Option<BodyId>,
    pub scene: Vec<Body>,
}

impl SheetBridgeRequest {
    fn trim(&self) -> u8 { match self.trim.as_str() { "short" => 1, "long" => 2, "none" => 3, _ => 0 } }
}

pub fn preview_sheet_bridge(m: &Model, req: SheetBridgeRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let (out, shown) = doc.preview_sheet_bridge(req.a, req.b, req.width, req.shape == "chamfer", req.sense, req.trim())?;
        let s = out[shown].as_ref().ok_or(KernelError::NoOp)?;
        Ok(body(&doc.kernel, 0, s)?)
    })
}

pub fn commit_sheet_bridge(m: &Model, req: SheetBridgeRequest) -> Result<SheetBridged, ApiError> {
    m.call(move |doc| {
        let (id, bridge) = doc.commit_sheet_bridge_replacing(req.replace, req.a, req.b, req.width, req.shape == "chamfer", req.sense, req.trim())?;
        Ok(SheetBridged { id, bridge, scene: bodies(doc)? })
    })
}

/// Plasticity's Patch: a sheet filling one closed loop of curves and body edges, each edge with
/// whether the sheet leaves it tangent to the body's face.
#[derive(Deserialize, Debug, Clone)]
pub struct PatchRequest {
    #[serde(default)]
    pub curves: Vec<CurveId>,
    #[serde(default)]
    pub edges: Vec<PatchEdge>,
    /// How far the sheet may stray from the loop (mm, Plasticity's Tolerance); 0 keeps the default.
    #[serde(default)]
    pub tolerance: f64,
    /// Patch › Method: a sheet body to trim by the edges instead of filling them.
    #[serde(default)]
    pub target: Option<BodyId>,
    /// "hole" (Trim to hole) or "sheet" (Trim to sheet), with `target`.
    #[serde(default)]
    pub method: String,
    /// Guide curves the sheet passes through inside the loop.
    #[serde(default)]
    pub guides: Vec<CurveId>,
}

#[derive(Deserialize, Debug, Clone)]
pub struct PatchEdge {
    pub body: BodyId,
    pub edge: u32,
    /// Tangent to the body's face along this edge (G1); `continuity` sets the level on its own.
    #[serde(default)]
    pub tangent: bool,
    /// 0 none, 1 tangent (G1), 2 its curvature too (G2); unset follows `tangent`.
    #[serde(default)]
    pub continuity: Option<u32>,
}

impl PatchRequest {
    fn edges(&self) -> Vec<(BodyId, u32, u32)> {
        self.edges.iter().map(|e| (e.body, e.edge, e.continuity.unwrap_or(u32::from(e.tangent)).min(2))).collect()
    }
}

pub fn preview_patch(m: &Model, req: PatchRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let sheet = match req.target {
            Some(t) => doc.preview_patch_trim(t, &req.edges(), req.method != "sheet")?,
            None => doc.preview_patch_guided(&req.curves, &req.edges(), req.tolerance, &req.guides)?,
        };
        Ok(body(&doc.kernel, 0, &sheet)?)
    })
}

pub fn commit_patch(m: &Model, req: PatchRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = match req.target {
            Some(t) => doc.commit_patch_trim(t, &req.edges(), req.method != "sheet")?,
            None => doc.commit_patch_guided(&req.curves, &req.edges(), req.tolerance, &req.guides)?,
        };
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Loft of curves: a sheet through `curves` in order, closed back on the first with `looped`.
#[derive(Deserialize, Debug, Clone)]
pub struct LoftSheetRequest {
    /// Drawn curves by id, and body edges as their curves.
    pub curves: Vec<GuideRef>,
    #[serde(default, rename = "loop")]
    pub looped: bool,
    /// Faces lying flat become trimmed planes (Plasticity's Simplify, on to begin with).
    #[serde(default = "yes")]
    pub simplify: bool,
    /// Guides (Shift+click): drawn curves or body edges the sheet's sides run along.
    #[serde(default)]
    pub guides: Vec<GuideRef>,
    /// Trim overlap (ADVANCED, with guides): Guides cuts open curves at the outermost guides;
    /// Profiles off runs the sheet on past the end curves to the guides' ends. Both on to begin with.
    #[serde(default = "yes", rename = "trimGuides")]
    pub trim_guides: bool,
    #[serde(default = "yes", rename = "trimProfiles")]
    pub trim_profiles: bool,
    /// Loft of faces: (body, face number) pairs, in order; makes a solid instead of a sheet.
    #[serde(default)]
    pub faces: Vec<(BodyId, u32)>,
}

impl LoftSheetRequest {
    fn sheet(&self, doc: &Document<Occt>) -> Result<<Occt as Kernel>::Solid, KernelError> {
        if !self.faces.is_empty() { return doc.preview_loft_faces(&self.faces) }
        if self.guides.is_empty() { return doc.preview_loft_sheet(&self.curves, self.looped, self.simplify) }
        if self.looped { return Err(KernelError::Invalid("a loop doesn't go with guides; turn Loop off")) }
        doc.preview_loft_sheet_guided(&self.curves, &self.guides, self.simplify, [self.trim_guides, self.trim_profiles])
    }
}

fn yes() -> bool { true }

pub fn preview_loft_sheet(m: &Model, req: LoftSheetRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let sheet = req.sheet(doc)?;
        Ok(body(&doc.kernel, 0, &sheet)?)
    })
}

pub fn commit_loft_sheet(m: &Model, req: LoftSheetRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let sheet = req.sheet(doc)?;
        let id = doc.add(sheet);
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Plasticity's Project, by what is selected: curves onto a body (`body`, with `dir`, `both` and
/// `hide`), two bodies against each other (`bodies`), or two curves against each other.
#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "mode", rename_all = "kebab-case")]
pub enum ProjectRequest {
    CurveBody {
        body: BodyId,
        #[serde(default)]
        faces: Vec<u32>,
        curves: Vec<CurveId>,
        dir: [f64; 3],
        #[serde(default)]
        both: bool,
        #[serde(default)]
        hide: bool,
    },
    BodyBody { bodies: [BodyId; 2] },
    /// The body's outline seen along `normal`, drawn on the plane through `origin`.
    Outline { body: BodyId, origin: [f64; 3], normal: [f64; 3] },
    CurveCurve { curves: [CurveId; 2] },
    /// Isoparam: the curve on `face` through `point`, along u (`u`) or v.
    Isoparam { body: BodyId, face: u32, point: [f64; 3], u: bool },
    /// Where the plane through `origin` square to `normal` crosses `faces` of `body` (all when empty).
    Section { body: BodyId, #[serde(default)] faces: Vec<u32>, origin: [f64; 3], normal: [f64; 3] },
}

/// The curves Project would make, without changing the document; Add Curves keeps them.
pub fn preview_project(m: &Model, req: ProjectRequest) -> Option<Result<Vec<Curve>, ApiError>> {
    m.preview(move |doc| Ok(match req {
        ProjectRequest::CurveBody { body, faces, curves, dir, both, hide } => doc.preview_project(body, &faces, &curves, DVec3::from(dir), both, hide)?,
        ProjectRequest::BodyBody { bodies: [a, b] } => doc.preview_meet(a, b)?,
        ProjectRequest::Outline { body, origin, normal } => {
            let normal = DVec3::from(normal);
            doc.preview_outline(body, DVec3::from(origin), normal, normal.any_orthonormal_vector())?
        }
        ProjectRequest::CurveCurve { curves: [a, b] } => doc.preview_project_curves(a, b)?,
        ProjectRequest::Isoparam { body, face, point, u } => vec![doc.preview_isoparam(body, face, DVec3::from(point), u)?],
        ProjectRequest::Section { body, faces, origin, normal } => doc.preview_section(body, &faces, DVec3::from(origin), DVec3::from(normal))?,
    }))
}

/// Plasticity's Draft Face: `faces` of `body` tilted by `angle` radians about the neutral plane
/// through `origin` square to `pull`.
#[derive(Deserialize, Debug, Clone)]
pub struct DraftRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    pub pull: [f64; 3],
    pub origin: [f64; 3],
    pub angle: f64,
    /// The manual's Grow (Tab): "moving" (the default), "fixed" or "none".
    #[serde(default)]
    pub grow: String,
    /// Taper Method Surface: the normal of the second reference face, whose plane through `origin`
    /// the faces tilt about; none tilts them about the plane square to the pull.
    #[serde(default)]
    pub neutral: Option<[f64; 3]>,
    /// Taper Methods Isocline and Normal: for each face, a point on its own neutral plane and its
    /// own angle, [x, y, z, angle]; empty uses `origin` and `angle` for all.
    #[serde(default)]
    pub each: Vec<[f64; 4]>,
}

impl DraftRequest {
    fn neutral(&self) -> DVec3 { DVec3::from(self.neutral.unwrap_or(self.pull)) }
}

pub fn preview_draft(m: &Model, req: DraftRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let t = doc.preview_draft_about(req.body, &req.faces, DVec3::from(req.pull), DVec3::from(req.origin), req.neutral(), req.angle, grow_of(&req.grow), &req.each)?;
        Ok(body(&doc.kernel, req.body, &t.solid)?)
    })
}

pub fn commit_draft(m: &Model, req: DraftRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_draft_about(req.body, &req.faces, DVec3::from(req.pull), DVec3::from(req.origin), req.neutral(), req.angle, grow_of(&req.grow), &req.each)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Thicken: a sheet body made solid, `front` along its faces' normals and `back` behind them. With
/// `faces`, Thicken Face: those faces of the body made into a new solid, the body kept.
#[derive(Deserialize, Debug, Clone)]
pub struct ThickenRequest {
    pub body: BodyId,
    pub front: f64,
    #[serde(default)]
    pub back: f64,
    #[serde(default)]
    pub faces: Vec<u32>,
}

pub fn preview_thicken(m: &Model, req: ThickenRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = if req.faces.is_empty() { doc.preview_thicken(req.body, req.front, req.back)? } else { doc.preview_thicken_faces(req.body, &req.faces, req.front, req.back)? };
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_thicken(m: &Model, req: ThickenRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = if req.faces.is_empty() { doc.commit_thicken(req.body, req.front, req.back)? } else { doc.commit_thicken_faces(req.body, &req.faces, req.front, req.back)? };
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Pipe: a tube along each of `curves`, round (`sides` 0) or polygonal, hollow with a `thickness`.
#[derive(Deserialize, Debug, Clone)]
pub struct PipeRequest {
    /// Drawn curves by id, or paths given whole (Distance 1 and 2 moved their ends).
    pub curves: Vec<GuideRef>,
    pub radius: f64,
    #[serde(default)]
    pub thickness: f64,
    #[serde(default)]
    pub sides: u32,
    /// The polygon section's turn about the path, radians.
    #[serde(default)]
    pub angle: f64,
    /// The section's size at the far end (1 when left out).
    #[serde(default = "one")]
    pub scale: f64,
    /// Plasticity's custom profile (C): a closed curve, by id or whole, swept in place of the round
    /// or polygon section.
    #[serde(default)]
    pub profile: Option<GuideRef>,
    /// "new" (or left out), "union", "difference" or "intersect" with `target`.
    #[serde(default)]
    pub op: Option<String>,
    #[serde(default)]
    pub target: Option<BodyId>,
    #[serde(default, rename = "keepTools")]
    pub keep_tools: bool,
}

impl PipeRequest {
    fn into_target(&self) -> Option<(BodyId, BooleanOp)> {
        let op = match self.op.as_deref() { Some("union") => BooleanOp::Union, Some("difference") => BooleanOp::Difference, Some("intersect") => BooleanOp::Intersection, _ => return None };
        self.target.map(|t| (t, op))
    }
}

pub fn preview_pipe(m: &Model, req: PipeRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let tubes = doc.preview_pipe_with(&req.curves, req.radius, req.thickness, req.sides, req.angle, req.scale, req.profile.as_ref())?;
        if let (Some("slice"), Some(target)) = (req.op.as_deref(), req.target) {
            let (cut, _) = doc.pipe_slice(target, &tubes)?;
            return Ok(body(&doc.kernel, target, &cut.solid)?);
        }
        if let Some((target, op)) = req.into_target() {
            let t = doc.pipe_into(target, &tubes, op)?;
            return Ok(body(&doc.kernel, target, &t.solid)?);
        }
        let mut tubes = tubes.into_iter();
        let first = tubes.next().ok_or(KernelError::Invalid("select the curves to run pipes along"))?;
        // Several tubes show as one preview body.
        let all = tubes.try_fold(first, |a, t| doc.kernel.boolean(&a, &t, BooleanOp::Union).map(|r| r.solid))?;
        Ok(body(&doc.kernel, 0, &all)?)
    })
}

pub fn commit_pipe(m: &Model, req: PipeRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = match (req.op.as_deref(), req.target) {
            (Some("slice"), Some(target)) => doc.commit_pipe_slice(&req.curves, req.radius, req.thickness, req.sides, req.angle, req.scale, req.profile.as_ref(), target, req.keep_tools)?,
            _ => doc.commit_pipe_with(&req.curves, req.radius, req.thickness, req.sides, req.angle, req.scale, req.profile.as_ref(), req.into_target(), req.keep_tools)?,
        };
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Toggle Surface Curvature: comb teeth along edge `edge` of `body`, `n` spans (160 if left out).
#[derive(Deserialize, Debug, Clone)]
pub struct EdgeCurvatureRequest {
    pub body: BodyId,
    pub edge: u32,
    #[serde(default)]
    pub n: Option<usize>,
    /// Measure `body`'s last fillet preview and not the body.
    #[serde(default)]
    pub preview: bool,
}

/// Plasticity's regions of drawn curves taken together: each region as a body (id 0) to draw and pick.
#[derive(Deserialize, Debug, Clone)]
pub struct CurveRegionsRequest { pub curves: Vec<CurveId> }

pub fn curve_regions(m: &Model, req: CurveRegionsRequest) -> Result<Vec<Body>, ApiError> {
    m.call(move |doc| {
        let sheets = doc.curve_regions(&req.curves)?;
        Ok(sheets.iter().map(|s| body(&doc.kernel, 0, s)).collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn edge_curvature(m: &Model, req: EdgeCurvatureRequest) -> Result<Vec<w3d_kernel::CombTooth>, ApiError> {
    m.call(move |doc| {
        let n = req.n.unwrap_or(160).clamp(1, 2000);
        Ok(if req.preview { doc.preview_edge_curvature(req.body, req.edge, n)? } else { doc.edge_curvature(req.body, req.edge, n)? })
    })
}

/// Constrained Surface: a sheet of the B-spline surface the UI fitted, as flat numbers (see
/// `Kernel::spline_sheet`).
#[derive(Deserialize, Debug, Clone)]
pub struct SplineSheetRequest {
    pub data: Vec<f64>,
    /// Further patches sewn on into one sheet (an N-sided fill).
    #[serde(default)]
    pub more: Vec<Vec<f64>>,
    /// Square's Refit: the sheet body the result replaces (keeping its id).
    #[serde(default)]
    pub replace: Option<BodyId>,
}

pub fn preview_spline_sheet(m: &Model, req: SplineSheetRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let sheet = doc.preview_spline_sheets(&req.data, &req.more)?;
        Ok(body(&doc.kernel, 0, &sheet)?)
    })
}

pub fn commit_spline_sheet(m: &Model, req: SplineSheetRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let id = match req.replace {
            Some(old) => doc.commit_spline_sheets_replacing(old, &req.data, &req.more)?,
            None => doc.commit_spline_sheets(&req.data, &req.more)?,
        };
        Ok(Duplicated { ids: vec![id], scene: bodies(doc)? })
    })
}

/// The Blender bridge's Outbox, received: each object Blender sent, made by the UI into B-spline
/// patches (a SubD cage through PolySplines) or left a plain mesh. See `Document::commit_incoming`.
#[derive(Deserialize, Debug, Clone, Default)]
pub struct OutboxItem {
    #[serde(default)]
    pub data: Vec<f64>,
    #[serde(default)]
    pub more: Vec<Vec<f64>>,
    /// A plain mesh as `Kernel::polyhedron` numbers.
    #[serde(default)]
    pub mesh: Option<Vec<f64>>,
    /// The body this object came in as last time, replaced keeping its id.
    #[serde(default)]
    pub replace: Option<BodyId>,
}

#[derive(Deserialize, Debug, Clone)]
pub struct OutboxRequest {
    pub items: Vec<OutboxItem>,
}

/// Per item its body (null where it failed) and why it failed (null where it went in).
#[derive(Serialize, Debug)]
pub struct Received {
    pub ids: Vec<Option<BodyId>>,
    pub errors: Vec<Option<String>>,
    pub scene: Vec<Body>,
}

pub fn commit_outbox(m: &Model, req: OutboxRequest) -> Result<Received, ApiError> {
    m.call(move |doc| {
        let items: Vec<w3d_kernel::Incoming> = req
            .items
            .into_iter()
            .map(|i| w3d_kernel::Incoming { data: i.data, more: i.more, mesh: i.mesh, replace: i.replace })
            .collect();
        let results = doc.commit_incoming(&items);
        let ids = results.iter().map(|r| r.as_ref().ok().copied()).collect();
        let errors = results.iter().map(|r| r.as_ref().err().map(|e| e.to_string())).collect();
        Ok(Received { ids, errors, scene: bodies(doc)? })
    })
}

/// Untrim: a sheet of the whole surface under each of `faces` of `body`, with the faces' edges
/// imprinted on it with `keep`.
#[derive(Deserialize, Debug, Clone)]
pub struct UntrimRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    /// Keep edges: the faces' edges imprinted on the sheets.
    #[serde(default)]
    pub keep: bool,
}

pub fn preview_untrim(m: &Model, req: UntrimRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let sheets = doc.preview_untrim(req.body, &req.faces, req.keep)?;
        let mut sheets = sheets.into_iter();
        let first = sheets.next().ok_or(KernelError::Invalid("select the faces to untrim"))?;
        // Several sheets show as one preview body.
        let all = sheets.try_fold(first, |a, s| doc.kernel.boolean(&a, &s, BooleanOp::Union).map(|r| r.solid))?;
        Ok(body(&doc.kernel, 0, &all)?)
    })
}

pub fn commit_untrim(m: &Model, req: UntrimRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = doc.commit_untrim(req.body, &req.faces, req.keep)?;
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Unwrap Face: each of `faces` of `body` laid flat on the XY plane as a new sheet.
#[derive(Deserialize, Debug, Clone)]
pub struct UnwrapRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
}

pub fn preview_unwrap(m: &Model, req: UnwrapRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let mut sheets = doc.preview_unwrap(req.body, &req.faces)?.into_iter();
        let first = sheets.next().ok_or(KernelError::Invalid("select the faces to unwrap"))?;
        let all = sheets.try_fold(first, |a, s| doc.kernel.boolean(&a, &s, BooleanOp::Union).map(|r| r.solid))?;
        Ok(body(&doc.kernel, 0, &all)?)
    })
}

pub fn commit_unwrap(m: &Model, req: UnwrapRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = doc.commit_unwrap(req.body, &req.faces)?;
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Extend Sheet: a sheet body grown `distance` past its open edge `edge`.
#[derive(Deserialize, Debug, Clone)]
pub struct ExtendSheetRequest {
    pub body: BodyId,
    pub edge: u32,
    /// More open edges of the same sheet, extended after `edge` in one step.
    #[serde(default)]
    pub more: Vec<u32>,
    pub distance: f64,
    /// Natural (follow the curvature) rather than Linear (straight on), when `shape` is not given.
    #[serde(default)]
    pub natural: bool,
    /// linear, natural, soft or reflective.
    #[serde(default)]
    pub shape: Option<SheetExtension>,
    /// Limit: carry on until this body, instead of by `distance`.
    #[serde(default)]
    pub limit: Option<BodyId>,
    /// Limit Outside: on through the body until the sheet comes out of its far side.
    #[serde(default)]
    pub outside: bool,
    /// Limit Inside: past where the sheet leaves the body from inside, to where it next meets it.
    #[serde(default)]
    pub inside: bool,
    /// Modify (on unless turned off): the sheet itself grows; off, the extension is a sheet of its own.
    #[serde(default = "yes")]
    pub modify: bool,
}

impl ExtendSheetRequest {
    fn how(&self) -> w3d_kernel::SheetLimit {
        use w3d_kernel::SheetLimit::*;
        if self.inside { Inside } else if self.outside { Outside } else { Minimal }
    }
    fn edges(&self) -> Vec<u32> {
        let mut v = vec![self.edge];
        for &e in &self.more { if !v.contains(&e) { v.push(e) } }
        v
    }
    fn shape(&self) -> SheetExtension {
        self.shape.unwrap_or(if self.natural { SheetExtension::Natural } else { SheetExtension::Linear })
    }
}

/// Move Face: `faces` of `body` turned by `angle` radians about `axis` through `pivot`, then moved
/// by `offset`, the faces round them following. With `edges` instead of faces, those edges move and
/// the flat faces beside them tilt (Move Edge).
#[derive(Deserialize, Debug, Clone)]
pub struct MoveFacesRequest {
    pub body: BodyId,
    #[serde(default)]
    pub faces: Vec<u32>,
    #[serde(default)]
    pub edges: Vec<u32>,
    #[serde(default)]
    pub offset: [f64; 3],
    #[serde(default)]
    pub pivot: [f64; 3],
    #[serde(default = "up")]
    pub axis: [f64; 3],
    #[serde(default)]
    pub angle: f64,
    /// Plasticity's Step: Prefer Step walls each moved face to where it was instead of growing
    /// its neighbours (Prefer Grow, the default).
    #[serde(default)]
    pub step: bool,
    /// Plasticity's Grow for faces moved out past the outer wall: "moving" (the default), "fixed"
    /// or "none".
    #[serde(default)]
    pub grow: String,
}

impl MoveFacesRequest {
    fn motion(&self) -> Result<Motion, ApiError> {
        MotionRequest { bodies: vec![self.body], offset: self.offset, pivot: self.pivot, axis: self.axis, angle: self.angle, scale: 1.0 }.motion()
    }
}

pub fn preview_move_faces(m: &Model, req: MoveFacesRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let t = if req.faces.is_empty() && !req.edges.is_empty() {
            doc.preview_move_edges(req.body, &req.edges, &req.motion()?)?
        } else if req.step {
            doc.preview_move_faces_step(req.body, &req.faces, &req.motion()?)?
        } else {
            doc.preview_move_faces_grow(req.body, &req.faces, &req.motion()?, grow_of(&req.grow))?
        };
        Ok(body(&doc.kernel, req.body, &t.solid)?)
    })
}

pub fn commit_move_faces(m: &Model, req: MoveFacesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        if req.faces.is_empty() && !req.edges.is_empty() {
            doc.commit_move_edges(req.body, &req.edges, &req.motion()?)?;
        } else if req.step {
            doc.commit_move_faces_step(req.body, &req.faces, &req.motion()?)?;
        } else {
            doc.commit_move_faces_grow(req.body, &req.faces, &req.motion()?, grow_of(&req.grow))?;
        }
        Ok(Committed { id: req.body, scene: bodies(doc)? })
    })
}

/// Surface control points of `body` moved: per point its face, its pole (as `face_poles` numbers
/// them) and the offset.
#[derive(Deserialize, Debug, Clone)]
pub struct MoveFacePolesRequest {
    pub body: BodyId,
    pub moves: Vec<(u32, u32, [f64; 3])>,
    /// Other bodies' points moved in the same undo step (Align Surface's Symmetric).
    #[serde(default)]
    pub more: Vec<MoveFacePolesRequest>,
}

fn pole_moves(req: &MoveFacePolesRequest) -> Vec<(u32, u32, DVec3)> {
    req.moves.iter().map(|&(f, p, d)| (f, p, DVec3::from_array(d))).collect()
}

pub fn preview_move_face_poles(m: &Model, req: MoveFacePolesRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_move_face_poles(req.body, &pole_moves(&req))?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_move_face_poles(m: &Model, req: MoveFacePolesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let all: Vec<_> = std::iter::once(&req).chain(&req.more).map(|r| (r.body, pole_moves(r))).collect();
        doc.commit_move_face_poles_many(&all)?;
        Ok(Committed { id: req.body, scene: bodies(doc)? })
    })
}

/// Subdivide: `faces` of `body` with their spans doubled.
#[derive(Deserialize, Debug, Clone)]
pub struct SubdivideFacesRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
}

pub fn commit_subdivide_faces(m: &Model, req: SubdivideFacesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        doc.commit_subdivide_faces(req.body, &req.faces)?;
        Ok(Committed { id: req.body, scene: bodies(doc)? })
    })
}

/// PolySplines: SubD cage to NURBS via OpenSubdiv (Catmull-Clark).
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SubdCageRequest {
    /// Cage vertices: [x, y, z] per vertex.
    pub vertices: Vec<[f64; 3]>,
    /// Cage faces: each face is a list of vertex indices (quads or triangles).
    pub faces: Vec<Vec<usize>>,
    /// Vertex crease weights (0 = smooth, >0 = sharp). Length = vertices.len().
    #[serde(default)]
    pub creases: Option<Vec<f32>>,
    /// Edge crease weights. Each is [[v1, v2], weight].
    #[serde(default)]
    pub edge_creases: Option<Vec<([usize; 2], f32)>>,
    /// UV coordinates for each vertex (optional). Length = vertices.len().
    #[serde(default)]
    pub uvs: Option<Vec<[f64; 2]>>,
}

/// Subdivision surface evaluation options.
#[derive(Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct SubdivOptionsRequest {
    /// Subdivision level (0 = cage, 1 = one level of Catmull-Clark, etc.)
    #[serde(default = "default_subdiv_level")]
    pub level: u32,
    /// Whether to use limit surface evaluation (true) or explicit refinement (false).
    #[serde(default = "default_true")]
    pub limit_surface: bool,
    /// Maximum number of vertices in the output (safety limit).
    #[serde(default = "default_max_vertices")]
    pub max_vertices: usize,
}

fn default_subdiv_level() -> u32 { 3 }
fn default_true() -> bool { true }
fn default_max_vertices() -> usize { 100_000 }

/// PolySplines preview: the refined mesh and patches.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PolySplinesPreview {
    /// The evaluated limit surface mesh (vertices, faces).
    pub mesh: (Vec<[f32; 3]>, Vec<Vec<u32>>),
    /// Bicubic B-spline patches (u-degree, v-degree, u-knots, v-knots, control points).
    pub patches: Vec<BsplinePatchOut>,
    /// Whether a solid can be made (closed cage with all quad faces).
    pub can_make_solid: bool,
}

/// A bicubic B-spline patch from the limit surface (serializable).
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BsplinePatchOut {
    pub degree_u: usize,
    pub degree_v: usize,
    pub knots_u: Vec<f64>,
    pub knots_v: Vec<f64>,
    /// Poles as [v][u] (row-major in v).
    pub poles: Vec<Vec<[f64; 3]>>,
    /// UV coordinates for each pole [v][u].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pole_uvs: Option<Vec<Vec<[f64; 2]>>>,
}

/// PolySplines commit result.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PolySplinesCommitted {
    pub id: BodyId,
    pub scene: Vec<Body>,
    /// The refined mesh (positions, faces).
    pub mesh: (Vec<[f32; 3]>, Vec<Vec<u32>>),
    /// The B-spline patches.
    pub patches: Vec<BsplinePatchOut>,
}

fn convert_cage(req: SubdCageRequest) -> SubdCage {
    SubdCage {
        vertices: req.vertices.into_iter().map(|v| DVec3::new(v[0], v[1], v[2])).collect(),
        faces: req.faces,
        creases: req.creases,
        edge_creases: req.edge_creases.map(|ec| ec.into_iter().map(|(v, w)| ((v[0], v[1]), w)).collect()),
        uvs: req.uvs,
    }
}

fn convert_options(req: SubdivOptionsRequest) -> SubdivOptions {
    SubdivOptions {
        level: req.level,
        limit_surface: req.limit_surface,
        max_vertices: req.max_vertices,
    }
}

fn convert_patches(patches: Vec<BsplinePatch>) -> Vec<BsplinePatchOut> {
    patches.into_iter().map(|p| BsplinePatchOut {
        degree_u: p.degree_u,
        degree_v: p.degree_v,
        knots_u: p.knots_u,
        knots_v: p.knots_v,
        poles: p.poles.into_iter().map(|row| row.into_iter().map(|v| [v.x, v.y, v.z]).collect()).collect(),
        pole_uvs: p.pole_uvs,
    }).collect()
}

/// Preview a PolySplines SubD cage subdivision.
pub fn preview_poly_splines(m: &Model, cage_req: SubdCageRequest, options_req: SubdivOptionsRequest) -> Option<Result<PolySplinesPreview, ApiError>> {
    m.preview(move |doc| {
        let cage = convert_cage(cage_req);
        let options = convert_options(options_req);
        let result = doc.kernel.subdivide_cage(&cage, &options)?;
        let can_make_solid = cage.faces.iter().all(|f| f.len() == 4) && !result.patches.is_empty();
        Ok(PolySplinesPreview {
            mesh: (result.mesh.0.into_iter().map(|v| [v.x as f32, v.y as f32, v.z as f32]).collect(), result.mesh.1.into_iter().map(|f| f.into_iter().map(|v| v as u32).collect()).collect()),
            patches: convert_patches(result.patches),
            can_make_solid,
        })
    })
}

/// Commit a PolySplines SubD cage as a solid (or mesh if not closed).
pub fn commit_poly_splines(m: &Model, cage_req: SubdCageRequest, options_req: SubdivOptionsRequest) -> Result<PolySplinesCommitted, ApiError> {
    m.call(move |doc| {
        let cage = convert_cage(cage_req);
        let options = convert_options(options_req);
        let result = doc.kernel.subdivide_cage(&cage, &options)?;
        let mesh = (result.mesh.0.into_iter().map(|v| [v.x as f32, v.y as f32, v.z as f32]).collect(), result.mesh.1.into_iter().map(|f| f.into_iter().map(|v| v as u32).collect()).collect());
        let patches = convert_patches(result.patches);
        // Only a closed all-quad cage gives a solid; anything else is refused rather than
        // standing in a placeholder body.
        let Some(solid) = result.solid else {
            return Err(ApiError::from("this cage does not make a closed solid; use quads only and close the cage".to_string()));
        };
        let id = doc.add(solid);
        Ok(PolySplinesCommitted { id, scene: bodies(doc)?, mesh, patches })
    })
}

/// Rebuild Face: `faces` of `body` given new B-spline surfaces (see `FaceRebuild`).
#[derive(Deserialize, Debug, Clone)]
pub struct RebuildFacesRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    #[serde(flatten)]
    pub how: FaceRebuild,
}

/// A Rebuild Face preview: the body, plus what each face became.
#[derive(Serialize, Debug)]
pub struct RebuildPreview {
    #[serde(flatten)]
    pub body: Body,
    pub rebuilt: Vec<RebuiltFace>,
    /// Each rebuilt face's new control points, rows of [x, y, z] (u slowest), in `rebuilt`'s order.
    pub nets: Vec<Vec<Vec<[f64; 3]>>>,
}

#[derive(Serialize, Debug)]
pub struct RebuildCommitted {
    pub id: BodyId,
    pub scene: Vec<Body>,
    pub rebuilt: Vec<RebuiltFace>,
}

/// Match Face: `faces` of `body` replaced by the surface of face `tface` of body `target`.
#[derive(Deserialize, Debug, Clone)]
pub struct MatchFacesRequest {
    pub body: BodyId,
    pub faces: Vec<u32>,
    pub target: BodyId,
    pub tface: u32,
    /// "moving" (the default), "fixed" or "none": what an inner face does past the outer wall.
    #[serde(default)]
    pub grow: String,
    /// Solver: "constrained" (default) or "xnurbs" - the method for solving the surface match
    #[serde(default = "default_solver")]
    pub solver: String,
    /// Skew factor (-1 to 1): how the sheet's UV flow is biased along the matched edge
    #[serde(default)]
    pub skew: f64,
}

fn default_solver() -> String {
    "constrained".to_string()
}

pub fn preview_match_faces(m: &Model, req: MatchFacesRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let solid = doc.preview_match_faces(req.body, &req.faces, req.target, req.tface, grow_of(&req.grow), &req.solver, req.skew)?;
        Ok(body(&doc.kernel, req.body, &solid)?)
    })
}

pub fn commit_match_faces(m: &Model, req: MatchFacesRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_match_faces(req.body, &req.faces, req.target, req.tface, grow_of(&req.grow), &req.solver, req.skew)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Raise Surface Degree: `faces` of `body`, or all its faces when empty.
#[derive(Deserialize, Debug, Clone)]
pub struct RaiseFacesRequest {
    pub body: BodyId,
    #[serde(default)]
    pub faces: Vec<u32>,
}

pub fn commit_raise_faces(m: &Model, req: RaiseFacesRequest) -> Result<RebuildCommitted, ApiError> {
    m.call(move |doc| {
        let rebuilt = doc.commit_raise_faces(req.body, &req.faces)?;
        Ok(RebuildCommitted { id: req.body, scene: bodies(doc)?, rebuilt })
    })
}

/// Remove Nominal Surface: `faces` of `body` made B-splines without raising their degree.
pub fn commit_nominal_faces(m: &Model, req: RaiseFacesRequest) -> Result<RebuildCommitted, ApiError> {
    m.call(move |doc| {
        let rebuilt = doc.commit_nominal_faces(req.body, &req.faces)?;
        Ok(RebuildCommitted { id: req.body, scene: bodies(doc)?, rebuilt })
    })
}

pub fn preview_rebuild_faces(m: &Model, req: RebuildFacesRequest) -> Option<Result<RebuildPreview, ApiError>> {
    m.preview(move |doc| {
        let (solid, rebuilt) = doc.preview_rebuild_faces(req.body, &req.faces, &req.how)?;
        let all = doc.kernel.face_poles(&solid);
        let nets = rebuilt.iter().map(|r| all.get(r.face as usize).map(|net| net.iter().map(|row| row.iter().map(|p| [p.x, p.y, p.z]).collect()).collect()).unwrap_or_default()).collect();
        Ok(RebuildPreview { body: body(&doc.kernel, req.body, &solid)?, rebuilt, nets })
    })
}

pub fn commit_rebuild_faces(m: &Model, req: RebuildFacesRequest) -> Result<RebuildCommitted, ApiError> {
    m.call(move |doc| {
        let rebuilt = doc.commit_rebuild_faces(req.body, &req.faces, &req.how)?;
        Ok(RebuildCommitted { id: req.body, scene: bodies(doc)?, rebuilt })
    })
}

pub fn preview_extend_sheet(m: &Model, req: ExtendSheetRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        if !req.modify {
            let piece = doc.preview_extension_edges(req.body, &req.edges(), req.distance, req.shape(), req.limit, req.how())?;
            return Ok(body(&doc.kernel, doc.next_id(), &piece)?);
        }
        let sheet = doc.preview_extend_sheet_edges(req.body, &req.edges(), req.distance, req.shape(), req.limit, req.how())?;
        Ok(body(&doc.kernel, req.body, &sheet)?)
    })
}

pub fn commit_extend_sheet(m: &Model, req: ExtendSheetRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = if req.modify {
            doc.commit_extend_sheet_edges(req.body, &req.edges(), req.distance, req.shape(), req.limit, req.how())?
        } else {
            doc.commit_extension_edges(req.body, &req.edges(), req.distance, req.shape(), req.limit, req.how())?
        };
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Join sheets: the bodies sewn into one where their open edges meet; closed, a solid.
#[derive(Deserialize, Debug, Clone)]
pub struct JoinSheetsRequest {
    pub bodies: Vec<BodyId>,
}

pub fn preview_join_sheets(m: &Model, req: JoinSheetsRequest) -> Option<Result<Body, ApiError>> {
    m.preview(move |doc| {
        let joined = doc.preview_join_sheets(&req.bodies)?;
        Ok(body(&doc.kernel, req.bodies[0], &joined)?)
    })
}

pub fn commit_join_sheets(m: &Model, req: JoinSheetsRequest) -> Result<Committed, ApiError> {
    m.call(move |doc| {
        let id = doc.commit_join_sheets(&req.bodies)?;
        Ok(Committed { id, scene: bodies(doc)? })
    })
}

/// Unjoin: a body taken apart into its faces (`faces`) or its separate pieces.
#[derive(Deserialize, Debug, Clone)]
pub struct UnjoinRequest {
    pub body: BodyId,
    #[serde(default)]
    pub faces: bool,
    /// Unjoin Faces: only these faces come away (the body keeps the rest).
    #[serde(default)]
    pub picked: Vec<u32>,
    /// Duplicate of faces: the picked faces copied as new sheets, the body left as it is.
    #[serde(default)]
    pub copy: bool,
    /// Delete Face that can't heal: the picked faces go and the rest stays as an open sheet.
    #[serde(default)]
    pub drop: bool,
}

pub fn commit_unjoin(m: &Model, req: UnjoinRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = if req.copy { doc.commit_copy_faces(req.body, &req.picked)? }
            else if req.drop { doc.commit_delete_faces_open(req.body, &req.picked)? }
            else if req.picked.is_empty() { doc.commit_unjoin(req.body, req.faces)? }
            else { doc.commit_unjoin_faces(req.body, &req.picked)? };
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Plasticity's Place: the bodies copied by one motion (scale, then turn, about `pivot`, then move by
/// `offset`), and with `op` combined with the body `target` the copies land on.
#[derive(Deserialize, Debug, Clone)]
pub struct PlaceRequest {
    #[serde(default)]
    pub bodies: Vec<BodyId>,
    /// Paste with Placement: place the copied bodies instead of `bodies`.
    #[serde(default)]
    pub clipboard: bool,
    pub motion: PlaceMotionIn,
    #[serde(default)]
    pub target: Option<BodyId>,
    #[serde(default = "primitive_new_op")]
    pub op: OpChoice,
}

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct PlaceMotionIn {
    pub offset: [f64; 3],
    pub pivot: [f64; 3],
    pub axis: [f64; 3],
    pub angle: f64,
    #[serde(default = "one")]
    pub scale: f64,
}

impl PlaceRequest {
    fn motion(&self) -> Motion {
        let m = self.motion;
        Motion { offset: DVec3::from_array(m.offset), pivot: DVec3::from_array(m.pivot), axis: DVec3::from_array(m.axis), angle: m.angle, scale: m.scale }
    }
    fn operation(&self) -> Operation {
        match self.op {
            OpChoice::Union => Operation::Union,
            OpChoice::Difference => Operation::Difference,
            OpChoice::Intersect => Operation::Intersect,
            OpChoice::Slice => Operation::Slice,
            OpChoice::New | OpChoice::Auto => Operation::NewBody,
        }
    }
}

/// Place's preview: the copies as phantoms, the target as it would be, and the new bodies a slice
/// (or a union that misses) would add.
#[derive(Serialize, Debug)]
pub struct PlacePreview {
    pub tools: Vec<Body>,
    pub result: Option<Body>,
    pub pieces: Vec<Body>,
}

pub fn preview_place(m: &Model, req: PlaceRequest) -> Option<Result<PlacePreview, ApiError>> {
    m.preview(move |doc| {
        let p = if req.clipboard { doc.preview_paste(&req.motion(), req.target, req.operation())? } else { doc.preview_place(&req.bodies, &req.motion(), req.target, req.operation())? };
        let result = match (&p.result, req.target) { (Some(t), Some(id)) => Some(body(&doc.kernel, id, &t.solid)?), _ => None };
        let next = doc.next_id();
        Ok(PlacePreview {
            tools: p.copies.iter().map(|s| body(&doc.kernel, 0, s)).collect::<Result<Vec<_>, _>>()?,
            result,
            pieces: p.pieces.iter().chain(&p.loose).enumerate().map(|(i, s)| body(&doc.kernel, next + i as BodyId, s)).collect::<Result<Vec<_>, _>>()?,
        })
    })
}

pub fn commit_place(m: &Model, req: PlaceRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = if req.clipboard { doc.commit_paste(&req.motion(), req.target, req.operation())? } else { doc.commit_place(&req.bodies, &req.motion(), req.target, req.operation())? };
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Copy with Placement: keep the bodies to paste later. Returns how many were copied.
pub fn copy_bodies(m: &Model, bodies: Vec<BodyId>) -> Result<usize, ApiError> {
    m.call(move |doc| Ok(doc.copy_bodies(&bodies)?))
}

/// The copy shared with other windows: the copied bodies written to `dir` and `meta` (the UI's
/// copy point, curves and stamp) beside them in clipboard.json, with the body count.
pub fn share_clipboard(m: &Model, dir: PathBuf, mut meta: serde_json::Value) -> Result<usize, ApiError> {
    m.call(move |doc| {
        let count = doc.write_clipboard(&dir)?;
        meta["count"] = serde_json::json!(count);
        std::fs::write(dir.join("clipboard.json"), meta.to_string()).map_err(|e| ApiError::from(e.to_string()))?;
        Ok(count)
    })
}

/// What another window last shared (see share_clipboard), or null.
pub fn shared_clipboard(dir: PathBuf) -> Option<serde_json::Value> {
    serde_json::from_str(&std::fs::read_to_string(dir.join("clipboard.json")).ok()?).ok()
}

/// The shared copy's bodies taken as this document's bodies to paste. Returns how many.
pub fn load_clipboard(m: &Model, dir: PathBuf) -> Result<usize, ApiError> {
    let count = shared_clipboard(dir.clone()).and_then(|v| v["count"].as_u64()).unwrap_or(0) as usize;
    m.call(move |doc| Ok(doc.read_clipboard(&dir, count)?))
}

/// Deform Solid and Sheet: `bodies` wrapped from a face of `reference` onto a face of `target`.
#[derive(Deserialize, Debug, Clone)]
pub struct DeformRequest {
    pub bodies: Vec<BodyId>,
    pub reference: BodyId,
    pub rface: u32,
    pub target: BodyId,
    pub tface: u32,
    #[serde(default = "unit_scale")]
    pub scale: [f64; 3],
    #[serde(default)]
    pub offset: [f64; 3],
    #[serde(default)]
    pub mirror: bool,
    #[serde(default)]
    pub swap: bool,
    #[serde(default)]
    pub normal: bool,
    #[serde(default)]
    pub reblend: bool,
    #[serde(default)]
    pub keep: bool,
    /// A reference curve and a target curve to deform along instead of faces (see DeformOptions).
    #[serde(default)]
    pub along: Vec<f64>,
}

fn unit_scale() -> [f64; 3] { [1.0; 3] }

impl DeformRequest {
    fn options(&self) -> w3d_kernel::DeformOptions {
        w3d_kernel::DeformOptions { scale: self.scale, offset: self.offset, mirror: self.mirror, swap: self.swap, normal: self.normal, reblend: self.reblend, along: self.along.clone() }
    }
}

pub fn preview_deform(m: &Model, req: DeformRequest) -> Option<Result<Vec<Body>, ApiError>> {
    m.preview(move |doc| {
        let made = doc.preview_deform(&req.bodies, req.reference, req.rface, req.target, req.tface, &req.options())?;
        Ok(req.bodies.iter().zip(made).map(|(id, s)| body(&doc.kernel, *id, &s)).collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn commit_deform(m: &Model, req: DeformRequest) -> Result<Duplicated, ApiError> {
    m.call(move |doc| {
        let ids = doc.commit_deform(&req.bodies, req.reference, req.rface, req.target, req.tface, &req.options(), req.keep)?;
        Ok(Duplicated { ids, scene: bodies(doc)? })
    })
}

/// Deform Curve: points on face `face` of `body` to (s, t, n) face coordinates, or back with `map`.
#[derive(Deserialize, Debug, Clone)]
pub struct FaceUvnRequest {
    pub body: BodyId,
    pub face: u32,
    #[serde(default)]
    pub map: bool,
    pub points: Vec<[f64; 3]>,
}

#[derive(Serialize, Debug)]
pub struct FaceUvn {
    pub size: [f64; 2],
    pub points: Vec<[f64; 3]>,
}

pub fn face_uvn(m: &Model, req: FaceUvnRequest) -> Result<FaceUvn, ApiError> {
    m.call(move |doc| {
        let pts: Vec<DVec3> = req.points.iter().map(|p| DVec3::from(*p)).collect();
        let (size, out) = doc.face_uvn(req.body, req.face, req.map, &pts)?;
        Ok(FaceUvn { size, points: out.into_iter().map(|p| p.to_array()).collect() })
    })
}

#[derive(Deserialize, Debug)]
pub struct EdgeFacesRequest {
    pub body: BodyId,
    pub edge: u32,
    #[serde(default)]
    pub points: Vec<[f64; 3]>,
    /// Measure the last fillet preview and not `body`.
    #[serde(default)]
    pub preview: bool,
}

/// Align Surface: the faces along an edge and their frames at the points, flat (see w3d_edge_faces).
pub fn edge_faces(m: &Model, req: EdgeFacesRequest) -> Result<Vec<f64>, ApiError> {
    m.call(move |doc| {
        let pts: Vec<DVec3> = req.points.iter().map(|p| DVec3::from(*p)).collect();
        Ok(if req.preview { doc.preview_edge_faces(req.body, req.edge, &pts)? } else { doc.edge_faces(req.body, req.edge, &pts)? })
    })
}

/// Toggle Points: each face's control points, as rows of [x, y, z] (u slowest).
pub fn face_poles(m: &Model, req: FaceSurfacesRequest) -> Result<Vec<Vec<Vec<[f64; 3]>>>, ApiError> {
    m.call(move |doc| Ok(doc.face_poles(req.body)?.into_iter().map(|rows| rows.into_iter().map(|r| r.into_iter().map(|p| p.to_array()).collect()).collect()).collect()))
}

/// Dimension: what each face of a body lies on, with its size.
#[derive(Deserialize, Debug, Clone)]
pub struct FaceSurfacesRequest {
    pub body: BodyId,
}

#[derive(Serialize, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum FaceSurfaceOut {
    Other,
    Plane { origin: [f64; 3], normal: [f64; 3] },
    Cylinder { origin: [f64; 3], axis: [f64; 3], radius: f64, outward: bool },
    Sphere { centre: [f64; 3], radius: f64, outward: bool },
    Round { radius: f64 },
}

pub fn face_surfaces(m: &Model, req: FaceSurfacesRequest) -> Result<Vec<FaceSurfaceOut>, ApiError> {
    m.call(move |doc| {
        Ok(doc.face_surfaces(req.body)?.into_iter().map(|f| match f {
            w3d_kernel::FaceSurface::Other => FaceSurfaceOut::Other,
            w3d_kernel::FaceSurface::Plane { origin, normal } => FaceSurfaceOut::Plane { origin: origin.to_array(), normal: normal.to_array() },
            w3d_kernel::FaceSurface::Cylinder { origin, axis, radius, outward } => FaceSurfaceOut::Cylinder { origin: origin.to_array(), axis: axis.to_array(), radius, outward },
            w3d_kernel::FaceSurface::Sphere { centre, radius, outward } => FaceSurfaceOut::Sphere { centre: centre.to_array(), radius, outward },
            w3d_kernel::FaceSurface::Round { radius } => FaceSurfaceOut::Round { radius },
        }).collect())
    })
}
