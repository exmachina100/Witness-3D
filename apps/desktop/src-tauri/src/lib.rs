//! Witness 3D desktop: Tauri commands over the modeling engine. Geometry never runs on the UI
//! thread; each command hands its work to the engine's thread and awaits the answer.

pub mod api;
pub mod bridge;
pub mod backup;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tauri::{Manager, State};

struct Model(Arc<api::Model>);

/// Run blocking model work off the async runtime's threads.
async fn on_model<R: Send + 'static>(
    model: &State<'_, Model>,
    f: impl FnOnce(&api::Model) -> R + Send + 'static,
) -> Result<R, String> {
    let m = model.0.clone();
    tauri::async_runtime::spawn_blocking(move || f(&m))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn scene(model: State<'_, Model>) -> Result<Vec<api::Body>, String> {
    on_model(&model, api::scene).await?
}

#[tauri::command]
async fn preview_extrude(
    model: State<'_, Model>,
    req: api::ExtrudeRequest,
) -> Result<Option<api::Preview>, String> {
    on_model(&model, move |m| api::preview(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_extrude(
    model: State<'_, Model>,
    req: api::ExtrudeRequest,
) -> Result<api::Committed, String> {
    on_model(&model, move |m| api::commit(m, req)).await?
}

#[tauri::command]
async fn curve_regions(model: State<'_, Model>, req: api::CurveRegionsRequest) -> Result<Vec<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::curve_regions(m, req)).await?
}

#[tauri::command]
async fn undo(model: State<'_, Model>) -> Result<Vec<api::Body>, String> {
    on_model(&model, api::undo).await?
}

#[tauri::command]
async fn redo(model: State<'_, Model>) -> Result<Vec<api::Body>, String> {
    on_model(&model, api::redo).await?
}

#[tauri::command]
async fn preview_blend(
    model: State<'_, Model>,
    req: api::BlendRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_blend(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_blend(
    model: State<'_, Model>,
    req: api::BlendRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_blend(m, req)).await?
}

#[tauri::command]
async fn preview_form(
    model: State<'_, Model>,
    req: api::FormRequest,
) -> Result<Option<api::Preview>, api::ApiError> {
    on_model(&model, move |m| api::preview_form(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_form(
    model: State<'_, Model>,
    req: api::FormRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_form(m, req)).await?
}

#[tauri::command]
async fn preview_poly_splines(
    model: State<'_, Model>,
    cage: api::SubdCageRequest,
    options: api::SubdivOptionsRequest,
) -> Result<Option<api::PolySplinesPreview>, api::ApiError> {
    on_model(&model, move |m| api::preview_poly_splines(m, cage, options))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_poly_splines(
    model: State<'_, Model>,
    cage: api::SubdCageRequest,
    options: api::SubdivOptionsRequest,
) -> Result<api::PolySplinesCommitted, api::ApiError> {
    on_model(&model, move |m| api::commit_poly_splines(m, cage, options)).await?
}

#[tauri::command]
async fn preview_primitive(
    model: State<'_, Model>,
    req: api::PrimitiveRequest,
) -> Result<Option<api::Preview>, api::ApiError> {
    on_model(&model, move |m| api::preview_primitive(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_primitive(
    model: State<'_, Model>,
    req: api::PrimitiveRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_primitive(m, req)).await?
}

#[tauri::command]
async fn preview_shell(
    model: State<'_, Model>,
    req: api::ShellRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_shell(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_shell(
    model: State<'_, Model>,
    req: api::ShellRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_shell(m, req)).await?
}

#[tauri::command]
async fn preview_mirror(
    model: State<'_, Model>,
    req: api::MirrorRequest,
) -> Result<Option<Vec<api::Body>>, api::ApiError> {
    on_model(&model, move |m| api::preview_mirror(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_mirror(
    model: State<'_, Model>,
    req: api::MirrorRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_mirror(m, req)).await?
}

#[tauri::command]
async fn preview_deform(
    model: State<'_, Model>,
    req: api::DeformRequest,
) -> Result<Option<Vec<api::Body>>, api::ApiError> {
    on_model(&model, move |m| api::preview_deform(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_deform(
    model: State<'_, Model>,
    req: api::DeformRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_deform(m, req)).await?
}

#[tauri::command]
async fn edge_faces(
    model: State<'_, Model>,
    req: api::EdgeFacesRequest,
) -> Result<Vec<f64>, api::ApiError> {
    on_model(&model, move |m| api::edge_faces(m, req)).await?
}

#[tauri::command]
async fn face_uvn(
    model: State<'_, Model>,
    req: api::FaceUvnRequest,
) -> Result<api::FaceUvn, api::ApiError> {
    on_model(&model, move |m| api::face_uvn(m, req)).await?
}

#[tauri::command]
async fn face_poles(
    model: State<'_, Model>,
    req: api::FaceSurfacesRequest,
) -> Result<Vec<Vec<Vec<[f64; 3]>>>, api::ApiError> {
    on_model(&model, move |m| api::face_poles(m, req)).await?
}

#[tauri::command]
async fn face_surfaces(
    model: State<'_, Model>,
    req: api::FaceSurfacesRequest,
) -> Result<Vec<api::FaceSurfaceOut>, api::ApiError> {
    on_model(&model, move |m| api::face_surfaces(m, req)).await?
}

#[tauri::command]
async fn preview_place(
    model: State<'_, Model>,
    req: api::PlaceRequest,
) -> Result<Option<api::PlacePreview>, api::ApiError> {
    on_model(&model, move |m| api::preview_place(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_place(
    model: State<'_, Model>,
    req: api::PlaceRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_place(m, req)).await?
}

#[tauri::command]
async fn set_mesh_quality(model: State<'_, Model>, quality: f64) -> Result<Vec<api::Body>, String> {
    on_model(&model, move |m| api::set_mesh_quality(m, quality)).await?
}

#[tauri::command]
async fn copy_bodies(model: State<'_, Model>, bodies: Vec<w3d_kernel::document::BodyId>) -> Result<usize, api::ApiError> {
    on_model(&model, move |m| api::copy_bodies(m, bodies)).await?
}

/// Where copies are shared between windows (Paste with Placement in another file).
fn clipboard_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("clipboard"))
}

#[tauri::command]
async fn share_clipboard(app: tauri::AppHandle, model: State<'_, Model>, meta: serde_json::Value) -> Result<usize, api::ApiError> {
    let dir = clipboard_dir(&app)?;
    on_model(&model, move |m| api::share_clipboard(m, dir, meta)).await?
}

#[tauri::command]
fn shared_clipboard(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    Ok(api::shared_clipboard(clipboard_dir(&app)?))
}

#[tauri::command]
async fn load_clipboard(app: tauri::AppHandle, model: State<'_, Model>) -> Result<usize, api::ApiError> {
    let dir = clipboard_dir(&app)?;
    on_model(&model, move |m| api::load_clipboard(m, dir)).await?
}

#[tauri::command]
async fn preview_array(
    model: State<'_, Model>,
    req: api::ArrayRequest,
) -> Result<Option<Vec<api::Body>>, api::ApiError> {
    on_model(&model, move |m| api::preview_array(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_array(
    model: State<'_, Model>,
    req: api::ArrayRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_array(m, req)).await?
}

#[tauri::command]
async fn preview_refillet(
    model: State<'_, Model>,
    req: api::RefilletRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_refillet(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_refillet(
    model: State<'_, Model>,
    req: api::RefilletRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_refillet(m, req)).await?
}

#[tauri::command]
async fn preview_remove_faces(
    model: State<'_, Model>,
    req: api::RemoveFacesRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_remove_faces(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_remove_faces(
    model: State<'_, Model>,
    req: api::RemoveFacesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_remove_faces(m, req)).await?
}

#[tauri::command]
async fn mesh_bodies(
    model: State<'_, Model>,
    ids: Vec<u32>,
    tolerance: f64,
    angle: Option<f64>,
    edge_tolerance: Option<f64>,
    edge_angle: Option<f64>,
    inflect: Option<bool>,
    radial: Option<bool>,
) -> Result<Vec<api::MeshOut>, api::ApiError> {
    let angle = angle.unwrap_or(0.5);
    let s = api::MeshSettings { tolerance, angle, edge_tolerance: edge_tolerance.unwrap_or(tolerance), edge_angle: edge_angle.unwrap_or(angle), inflect: inflect.unwrap_or(false), radial: radial.unwrap_or(false) };
    on_model(&model, move |m| api::mesh_bodies_with(m, ids, s)).await?
}

#[tauri::command]
async fn hidden_lines(
    model: State<'_, Model>,
    req: api::DrawingRequest,
) -> Result<Vec<api::DrawnLineOut>, api::ApiError> {
    on_model(&model, move |m| api::hidden_lines(m, req)).await?
}

#[tauri::command]
async fn write_export(path: std::path::PathBuf, data: Vec<u8>) -> Result<(), api::ApiError> {
    api::write_export(path, data)
}

#[tauri::command]
async fn preview_cut(
    model: State<'_, Model>,
    req: api::CutRequest,
) -> Result<Option<Vec<api::Body>>, api::ApiError> {
    on_model(&model, move |m| api::preview_cut(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_cut(
    model: State<'_, Model>,
    req: api::CutRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_cut(m, req)).await?
}

#[tauri::command]
async fn commit_reverse_sheets(
    model: State<'_, Model>,
    req: api::UnifyRequest,
) -> Result<Vec<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::commit_reverse_sheets(m, req)).await?
}

#[tauri::command]
async fn boundary_edges(
    model: State<'_, Model>,
    req: api::UnifyRequest,
) -> Result<Vec<api::BoundaryEdges>, api::ApiError> {
    on_model(&model, move |m| api::boundary_edges(m, req)).await?
}

#[tauri::command]
async fn fillet_faces(
    model: State<'_, Model>,
    req: api::RemoveFacesRequest,
) -> Result<Vec<u32>, api::ApiError> {
    on_model(&model, move |m| api::fillet_faces(m, req)).await?
}

#[tauri::command]
async fn commit_unify(
    model: State<'_, Model>,
    req: api::UnifyRequest,
) -> Result<api::Unified, api::ApiError> {
    on_model(&model, move |m| api::commit_unify(m, req)).await?
}

#[tauri::command]
async fn preview_imprint(
    model: State<'_, Model>,
    req: api::ImprintRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_imprint(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_imprint(
    model: State<'_, Model>,
    req: api::ImprintRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_imprint(m, req)).await?
}

#[tauri::command]
async fn preview_isoparam_split(
    model: State<'_, Model>,
    req: api::IsoparamSplitRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_isoparam_split(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_isoparam_split(
    model: State<'_, Model>,
    req: api::IsoparamSplitRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_isoparam_split(m, req)).await?
}

#[tauri::command]
async fn preview_offset_edges(
    model: State<'_, Model>,
    req: api::OffsetEdgesRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_offset_edges(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_offset_edges(
    model: State<'_, Model>,
    req: api::OffsetEdgesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_offset_edges(m, req)).await?
}

#[tauri::command]
async fn preview_join_sheets(
    model: State<'_, Model>,
    req: api::JoinSheetsRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_join_sheets(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_join_sheets(
    model: State<'_, Model>,
    req: api::JoinSheetsRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_join_sheets(m, req)).await?
}

#[tauri::command]
async fn commit_unjoin(
    model: State<'_, Model>,
    req: api::UnjoinRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_unjoin(m, req)).await?
}

#[tauri::command]
async fn preview_match_faces(
    model: State<'_, Model>,
    req: api::MatchFacesRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_match_faces(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_match_faces(
    model: State<'_, Model>,
    req: api::MatchFacesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_match_faces(m, req)).await?
}

#[tauri::command]
async fn commit_raise_faces(
    model: State<'_, Model>,
    req: api::RaiseFacesRequest,
) -> Result<api::RebuildCommitted, api::ApiError> {
    on_model(&model, move |m| api::commit_raise_faces(m, req)).await?
}

#[tauri::command]
async fn commit_nominal_faces(
    model: State<'_, Model>,
    req: api::RaiseFacesRequest,
) -> Result<api::RebuildCommitted, api::ApiError> {
    on_model(&model, move |m| api::commit_nominal_faces(m, req)).await?
}

#[tauri::command]
async fn commit_subdivide_faces(
    model: State<'_, Model>,
    req: api::SubdivideFacesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_subdivide_faces(m, req)).await?
}

#[tauri::command]
async fn preview_move_faces(
    model: State<'_, Model>,
    req: api::MoveFacesRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_move_faces(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_move_faces(
    model: State<'_, Model>,
    req: api::MoveFacesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_move_faces(m, req)).await?
}

#[tauri::command]
async fn preview_move_face_poles(
    model: State<'_, Model>,
    req: api::MoveFacePolesRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_move_face_poles(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_move_face_poles(
    model: State<'_, Model>,
    req: api::MoveFacePolesRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_move_face_poles(m, req)).await?
}

#[tauri::command]
async fn preview_rebuild_faces(
    model: State<'_, Model>,
    req: api::RebuildFacesRequest,
) -> Result<Option<api::RebuildPreview>, api::ApiError> {
    on_model(&model, move |m| api::preview_rebuild_faces(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_rebuild_faces(
    model: State<'_, Model>,
    req: api::RebuildFacesRequest,
) -> Result<api::RebuildCommitted, api::ApiError> {
    on_model(&model, move |m| api::commit_rebuild_faces(m, req)).await?
}

#[tauri::command]
async fn preview_extend_sheet(
    model: State<'_, Model>,
    req: api::ExtendSheetRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_extend_sheet(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_extend_sheet(
    model: State<'_, Model>,
    req: api::ExtendSheetRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_extend_sheet(m, req)).await?
}

#[tauri::command]
async fn preview_thicken(
    model: State<'_, Model>,
    req: api::ThickenRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_thicken(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn preview_pipe(
    model: State<'_, Model>,
    req: api::PipeRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_pipe(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_pipe(
    model: State<'_, Model>,
    req: api::PipeRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_pipe(m, req)).await?
}

#[tauri::command]
async fn edge_curvature(
    model: State<'_, Model>,
    req: api::EdgeCurvatureRequest,
) -> Result<Vec<w3d_kernel::CombTooth>, api::ApiError> {
    on_model(&model, move |m| api::edge_curvature(m, req)).await?
}

#[tauri::command]
async fn preview_spline_sheet(
    model: State<'_, Model>,
    req: api::SplineSheetRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_spline_sheet(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_spline_sheet(
    model: State<'_, Model>,
    req: api::SplineSheetRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_spline_sheet(m, req)).await?
}

#[tauri::command]
async fn preview_untrim(
    model: State<'_, Model>,
    req: api::UntrimRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_untrim(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_untrim(
    model: State<'_, Model>,
    req: api::UntrimRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_untrim(m, req)).await?
}

#[tauri::command]
async fn preview_unwrap(
    model: State<'_, Model>,
    req: api::UnwrapRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_unwrap(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_unwrap(
    model: State<'_, Model>,
    req: api::UnwrapRequest,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::commit_unwrap(m, req)).await?
}

#[tauri::command]
async fn commit_thicken(
    model: State<'_, Model>,
    req: api::ThickenRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_thicken(m, req)).await?
}

#[tauri::command]
async fn preview_bridge_surface(
    model: State<'_, Model>,
    req: api::BridgeSurfaceRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_bridge_surface(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn preview_sheet_bridge(
    model: State<'_, Model>,
    req: api::SheetBridgeRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_sheet_bridge(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_sheet_bridge(
    model: State<'_, Model>,
    req: api::SheetBridgeRequest,
) -> Result<api::SheetBridged, api::ApiError> {
    on_model(&model, move |m| api::commit_sheet_bridge(m, req)).await?
}

#[tauri::command]
async fn commit_retrim(
    model: State<'_, Model>,
    req: api::RetrimRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_retrim(m, req)).await?
}

#[tauri::command]
async fn commit_bridge_surface(
    model: State<'_, Model>,
    req: api::BridgeSurfaceRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_bridge_surface(m, req)).await?
}

#[tauri::command]
async fn preview_patch(
    model: State<'_, Model>,
    req: api::PatchRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_patch(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_patch(
    model: State<'_, Model>,
    req: api::PatchRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_patch(m, req)).await?
}

#[tauri::command]
async fn preview_loft_sheet(
    model: State<'_, Model>,
    req: api::LoftSheetRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_loft_sheet(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_loft_sheet(
    model: State<'_, Model>,
    req: api::LoftSheetRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_loft_sheet(m, req)).await?
}

#[tauri::command]
async fn preview_project(
    model: State<'_, Model>,
    req: api::ProjectRequest,
) -> Result<Option<Vec<w3d_kernel::Curve>>, api::ApiError> {
    on_model(&model, move |m| api::preview_project(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn preview_draft(
    model: State<'_, Model>,
    req: api::DraftRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_draft(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_draft(
    model: State<'_, Model>,
    req: api::DraftRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_draft(m, req)).await?
}

#[tauri::command]
async fn replace_curves(
    model: State<'_, Model>,
    req: api::ReplaceCurvesRequest,
) -> Result<api::AddedCurves, api::ApiError> {
    on_model(&model, move |m| api::replace_curves(m, req)).await?
}

#[tauri::command]
async fn preview_offset(
    model: State<'_, Model>,
    req: api::OffsetRequest,
) -> Result<Option<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::preview_offset(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_offset(
    model: State<'_, Model>,
    req: api::OffsetRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_offset(m, req)).await?
}

#[tauri::command]
async fn commit_stretch(
    model: State<'_, Model>,
    req: api::StretchRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_stretch(m, req)).await?
}

#[tauri::command]
async fn commit_motion(
    model: State<'_, Model>,
    req: api::MotionRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_motion(m, req)).await?
}

#[tauri::command]
async fn adopt_body(
    model: State<'_, Model>,
    req: api::AdoptRequest,
) -> Result<Vec<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::adopt_body(m, req)).await?
}

#[tauri::command]
async fn delete_bodies(
    model: State<'_, Model>,
    ids: Vec<u32>,
) -> Result<Vec<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::delete_bodies(m, ids)).await?
}

#[tauri::command]
async fn curves(model: State<'_, Model>) -> Result<Vec<api::CurveOut>, String> {
    on_model(&model, api::curves).await
}

#[tauri::command]
async fn add_curves(
    model: State<'_, Model>,
    curves: Vec<w3d_kernel::Curve>,
) -> Result<api::AddedCurves, api::ApiError> {
    on_model(&model, move |m| api::add_curves(m, curves)).await?
}

#[tauri::command]
async fn join_curves(
    model: State<'_, Model>,
    ids: Vec<u32>,
) -> Result<api::AddedCurves, api::ApiError> {
    on_model(&model, move |m| api::join_curves(m, ids)).await?
}

#[tauri::command]
async fn delete_items(
    model: State<'_, Model>,
    bodies: Vec<u32>,
    curves: Vec<u32>,
) -> Result<Vec<api::Body>, api::ApiError> {
    on_model(&model, move |m| api::delete_items(m, bodies, curves)).await?
}

#[tauri::command]
async fn preview_boolean(
    model: State<'_, Model>,
    req: api::BooleanRequest,
) -> Result<Option<api::BooleanPreview>, api::ApiError> {
    on_model(&model, move |m| api::preview_boolean(m, req))
        .await?
        .transpose()
}

#[tauri::command]
async fn commit_boolean(
    model: State<'_, Model>,
    req: api::BooleanRequest,
) -> Result<api::Committed, api::ApiError> {
    on_model(&model, move |m| api::commit_boolean(m, req)).await?
}

#[tauri::command]
async fn duplicate_bodies(
    model: State<'_, Model>,
    ids: Vec<u32>,
) -> Result<api::Duplicated, api::ApiError> {
    on_model(&model, move |m| api::duplicate_bodies(m, ids)).await?
}

#[tauri::command]
async fn new_document(app: tauri::AppHandle, model: State<'_, Model>) -> Result<Vec<api::Body>, String> {
    let startup = startup_scene(&app).ok();
    on_model(&model, move |m| api::new_document(m, startup)).await?
}

/// Where File › Save As Startup Scene keeps the scene every new document starts from.
fn startup_scene(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("startup.w3d"))
}

/// Save the document as the startup scene. Saving it never names the open file.
#[tauri::command]
async fn save_startup_scene(app: tauri::AppHandle, model: State<'_, Model>) -> Result<(), String> {
    let path = startup_scene(&app)?;
    if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())? }
    on_model(&model, move |m| api::save(m, path)).await?
}

/// The asset library: one STEP file per asset in the app's config folder (Mark as Asset).
fn asset_path(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let clean: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || " _-".contains(*c)).collect();
    let clean = clean.trim();
    if clean.is_empty() { return Err("an asset needs a name".into()) }
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("assets").join(format!("{clean}.step")))
}

/// Mark as Asset: the body kept in the library under `name`, replacing one of that name.
#[tauri::command]
async fn mark_asset(app: tauri::AppHandle, model: State<'_, Model>, id: u32, name: String) -> Result<(), String> {
    let path = asset_path(&app, &name)?;
    if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())? }
    on_model(&model, move |m| api::export_step(m, id, path, None, None)).await?
}

/// The library's asset names, sorted.
#[tauri::command]
fn list_assets(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("assets");
    let Ok(read) = std::fs::read_dir(&dir) else { return Ok(Vec::new()) };
    let mut names: Vec<String> = read.filter_map(|e| e.ok()).map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("step")))
        .filter_map(|p| p.file_stem().map(|s| s.to_string_lossy().into_owned())).collect();
    names.sort();
    Ok(names)
}

/// The asset as a new body, one undo step.
#[tauri::command]
async fn insert_asset(app: tauri::AppHandle, model: State<'_, Model>, name: String) -> Result<api::Committed, String> {
    let path = asset_path(&app, &name)?;
    if !path.exists() { return Err("that asset is no longer in the library".into()) }
    on_model(&model, move |m| api::import_step(m, path)).await?
}

/// An asset's STEP text, for an asset pack.
#[tauri::command]
fn asset_data(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let path = asset_path(&app, &name)?;
    std::fs::read_to_string(&path).map_err(|_| "that asset is no longer in the library".to_string())
}

/// An asset from a pack put into the library under `name`, replacing one of that name.
#[tauri::command]
fn put_asset_data(app: tauri::AppHandle, name: String, text: String) -> Result<(), String> {
    if text.is_empty() { return Err(format!("the asset {name} has no shape")) }
    let path = asset_path(&app, &name)?;
    if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())? }
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_asset(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let path = asset_path(&app, &name)?;
    if path.exists() { std::fs::remove_file(&path).map_err(|e| e.to_string())? }
    Ok(())
}

/// Go back to the seed enclosure for new documents.
#[tauri::command]
fn reset_startup_scene(app: tauri::AppHandle) -> Result<bool, String> {
    let path = startup_scene(&app)?;
    if !path.exists() { return Ok(false) }
    std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Where backups for emergencies go (Preferences › Backup): the app's data folder.
fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("backup"))
}

/// Write this window's backup of the document, replacing its last one.
#[tauri::command]
async fn backup_save(app: tauri::AppHandle, model: State<'_, Model>, document: String) -> Result<(), String> {
    let dir = backup_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let pid = std::process::id();
    let path = dir.join(backup::file_name(&document, pid));
    let tmp = dir.join(format!(".writing~{pid}"));
    on_model(&model, move |m| api::save(m, tmp)).await??;
    backup::clear_own(&dir, pid);
    std::fs::rename(dir.join(format!(".writing~{pid}")), &path).map_err(|e| e.to_string())
}

/// The backups other runs left behind (a crash), newest first.
#[tauri::command]
fn backup_list(app: tauri::AppHandle) -> Result<Vec<backup::Entry>, String> {
    Ok(backup::list(&backup_dir(&app)?, std::process::id()))
}

/// Open a backup as the document. It stays a backup until saved somewhere.
#[tauri::command]
async fn backup_open(app: tauri::AppHandle, model: State<'_, Model>, path: PathBuf) -> Result<Vec<api::Body>, String> {
    if !backup::is_backup(&backup_dir(&app)?, &path) { return Err("not a backup".into()) }
    on_model(&model, move |m| api::open(m, path)).await?
}

/// Throw a backup away.
#[tauri::command]
fn backup_discard(app: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    if !backup::is_backup(&backup_dir(&app)?, &path) { return Err("not a backup".into()) }
    std::fs::remove_file(path).map_err(|e| e.to_string())
}

/// Show `path` in the system's file explorer: a folder opened, a file selected in its folder.
fn reveal(path: &Path) -> Result<(), String> {
    if !path.exists() { return Err(format!("{} is not there any more", path.display())) }
    let dir = path.is_dir();
    #[cfg(target_os = "windows")]
    let run = if dir { std::process::Command::new("explorer").arg(path).spawn() } else { std::process::Command::new("explorer").arg(format!("/select,{}", path.display())).spawn() };
    #[cfg(target_os = "macos")]
    let run = if dir { std::process::Command::new("open").arg(path).spawn() } else { std::process::Command::new("open").arg("-R").arg(path).spawn() };
    #[cfg(all(unix, not(target_os = "macos")))]
    let run = std::process::Command::new("xdg-open").arg(if dir { path } else { path.parent().unwrap_or(path) }).spawn();
    run.map(|_| ()).map_err(|e| e.to_string())
}

/// The file tab's Reveal in File Explorer (2026.2): the open document's file.
#[tauri::command]
fn reveal_path(path: PathBuf) -> Result<(), String> { reveal(&path) }

/// The MCP server the installer ships (resources/mcp/witness-mcp.mjs, bundled by
/// scripts/package-mcp.mjs), for Preferences › MCP's client config; None in a build without it.
#[tauri::command]
fn mcp_server_path(app: tauri::AppHandle) -> Option<String> {
    use tauri::Manager;
    let p = app.path().resolve("mcp/witness-mcp.mjs", tauri::path::BaseDirectory::Resource).ok()?;
    p.is_file().then(|| p.to_string_lossy().into_owned())
}

/// The file tab's Browse Backups (2026.2): the backup folder.
#[tauri::command]
fn reveal_backups(app: tauri::AppHandle) -> Result<(), String> {
    let dir = backup_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    reveal(&dir)
}

/// P-Menu › New Window: another copy of the app, starting a document of its own.
#[tauri::command]
fn new_window() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::process::Command::new(exe).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn app_state(model: State<'_, Model>) -> Result<Option<serde_json::Value>, String> {
    on_model(&model, api::app_state).await?
}

#[tauri::command]
async fn set_app_state(model: State<'_, Model>, state: Option<serde_json::Value>) -> Result<(), String> {
    on_model(&model, move |m| api::set_app_state(m, state)).await?
}

#[tauri::command]
async fn save(model: State<'_, Model>, path: PathBuf) -> Result<(), String> {
    on_model(&model, move |m| api::save(m, path)).await?
}

#[tauri::command]
async fn open(model: State<'_, Model>, path: PathBuf) -> Result<Vec<api::Body>, String> {
    on_model(&model, move |m| api::open(m, path)).await?
}

/// A recent .w3d dragged into the session: its bodies and curves added to the open document.
#[tauri::command]
async fn append_file(model: State<'_, Model>, path: PathBuf) -> Result<api::Appended, String> {
    on_model(&model, move |m| api::append(m, path)).await?
}

/// A .w3d the app was started with (double-clicked in the file manager, or `witness-3d model.w3d`),
/// handed to the UI once, which opens it as File › Open would.
struct StartupFile(Mutex<Option<PathBuf>>);

/// The first argument that names a .w3d file.
fn w3d_arg(args: impl IntoIterator<Item = String>) -> Option<PathBuf> {
    args.into_iter()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("w3d")))
}

#[tauri::command]
fn startup_file(file: State<'_, StartupFile>) -> Option<PathBuf> {
    file.0.lock().ok()?.take()
}

#[tauri::command]
async fn import_step(model: State<'_, Model>, path: PathBuf) -> Result<api::Committed, String> {
    on_model(&model, move |m| api::import_step(m, path)).await?
}

/// A PNG or JPEG for File › Import, which places it as a reference image in the UI.
#[tauri::command]
async fn read_image(path: PathBuf) -> Result<tauri::ipc::Response, String> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("png" | "jpg" | "jpeg")) { return Err("reference images are .png or .jpg files".into()) }
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > 64 << 20 { return Err("that image is over 64 MB".into()) }
    Ok(tauri::ipc::Response::new(std::fs::read(&path).map_err(|e| e.to_string())?))
}

/// A mesh or SVG file for File › Import, read in the UI (STL, 3MF, FBX, OBJ, SVG).
#[tauri::command]
async fn read_import(path: PathBuf) -> Result<tauri::ipc::Response, String> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("stl" | "3mf" | "fbx" | "obj" | "svg")) { return Err("this file type is not read".into()) }
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > 256 << 20 { return Err("that file is over 256 MB".into()) }
    Ok(tauri::ipc::Response::new(std::fs::read(&path).map_err(|e| e.to_string())?))
}

/// An installed font for the Text command's font list.
#[derive(serde::Serialize, Debug, PartialEq)]
struct SystemFont { name: String, path: PathBuf }

/// The folders fonts are installed in, for everyone and for this user.
fn font_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    let mut dirs: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "windows") {
        dirs.push(std::env::var_os("WINDIR").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from).join("Fonts"));
        if let Some(local) = std::env::var_os("LOCALAPPDATA") { dirs.push(PathBuf::from(local).join(r"Microsoft\Windows\Fonts")) }
    } else if cfg!(target_os = "macos") {
        dirs.extend(["/System/Library/Fonts", "/Library/Fonts"].map(PathBuf::from));
        if let Some(h) = &home { dirs.push(h.join("Library/Fonts")) }
    } else {
        dirs.extend(["/usr/share/fonts", "/usr/local/share/fonts"].map(PathBuf::from));
        if let Some(h) = &home { dirs.extend([h.join(".local/share/fonts"), h.join(".fonts")]) }
    }
    dirs
}

/// The TrueType fonts (.ttf; web/src/text.js reads only TrueType outlines) under `dirs`, a few
/// folders deep, named by file and sorted by name.
fn font_files(dirs: &[PathBuf]) -> Vec<SystemFont> {
    fn walk(dir: &std::path::Path, depth: u32, out: &mut Vec<SystemFont>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            let path = e.path();
            if path.is_dir() { if depth < 4 { walk(&path, depth + 1, out) } continue }
            if !path.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("ttf")) { continue }
            if let Some(stem) = path.file_stem().and_then(|x| x.to_str()) { out.push(SystemFont { name: stem.replace('_', " "), path }) }
            if out.len() >= 4000 { return }
        }
    }
    let mut out = Vec::new();
    for d in dirs { walk(d, 0, &mut out) }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.path.cmp(&b.path)));
    out.dedup_by(|a, b| a.name == b.name);
    out
}

#[tauri::command]
async fn system_fonts() -> Vec<SystemFont> {
    font_files(&font_dirs())
}

/// An installed font's bytes for the Text command.
#[tauri::command]
async fn read_font(path: PathBuf) -> Result<tauri::ipc::Response, String> {
    if !path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("ttf")) { return Err("only TrueType fonts (.ttf) are read".into()) }
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > 32 << 20 { return Err("that font is over 32 MB".into()) }
    Ok(tauri::ipc::Response::new(std::fs::read(&path).map_err(|e| e.to_string())?))
}

/// A DXF drawing's text for File › Import, which turns it into curves in the UI (web/src/dxf.js).
#[tauri::command]
async fn read_dxf(path: PathBuf) -> Result<String, String> {
    let dxf = path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("dxf"));
    if !dxf { return Err("only .dxf drawings are read this way".into()) }
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > 256 << 20 { return Err("that drawing is over 256 MB".into()) }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    // Older DXFs are in the drawing's code page; anything not UTF-8 only matters inside text entities.
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
async fn export_step(model: State<'_, Model>, id: u32, path: PathBuf, motion: Option<api::MotionRequest>, mirror: Option<api::MirrorPlane>) -> Result<(), String> {
    on_model(&model, move |m| api::export_step(m, id, path, motion, mirror)).await?
}

/// The model or its outliner changed; send it to bridges (Blender, Cinema 4D) with Live Link on. Returns (connected, live).
#[tauri::command]
async fn bridge_changed(
    bridge: State<'_, Option<bridge::Bridge>>,
    outline: Option<serde_json::Value>,
) -> Result<(usize, usize), String> {
    let Some(b) = bridge.inner().clone() else {
        return Ok((0, 0));
    };
    if let Some(o) = outline {
        b.set_outline(o);
    }
    tauri::async_runtime::spawn_blocking(move || {
        b.changed();
        b.status()
    })
    .await
    .map_err(|e| e.to_string())
}

/// The UI made an Outbox upload into bodies: answer the Blender add-on that sent it.
#[tauri::command]
fn bridge_put_done(bridge: State<'_, Option<bridge::Bridge>>, request: u64, result: serde_json::Value) -> bool {
    bridge.as_ref().is_some_and(|b| b.put_done(request, result))
}

/// Objects from Blender's Outbox as bodies, in one undo step.
#[tauri::command]
async fn commit_outbox(model: State<'_, Model>, req: api::OutboxRequest) -> Result<api::Received, api::ApiError> {
    on_model(&model, move |m| api::commit_outbox(m, req)).await?
}

/// Preferences › Network, in the app's config folder.
fn network_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("network.json"))
}

fn network_settings(app: &tauri::AppHandle) -> bridge::Settings {
    let text = network_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok());
    bridge::Settings::read(text.as_deref())
}

#[tauri::command]
fn network_prefs(app: tauri::AppHandle) -> bridge::Settings {
    network_settings(&app)
}

/// Keep the bridge settings; they take effect the next time the app starts.
#[tauri::command]
fn set_network_prefs(app: tauri::AppHandle, prefs: bridge::Settings) -> Result<(), String> {
    let path = network_file(&app)?;
    if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())? }
    std::fs::write(path, serde_json::to_string(&prefs).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

#[tauri::command]
fn bridge_status(bridge: State<'_, Option<bridge::Bridge>>) -> (usize, usize) {
    bridge.as_ref().map_or((0, 0), |b| b.status())
}

/// Where the user's API key for `provider` is kept: the app's config folder, never the repo or a
/// document. `provider` is "openai" (any OpenAI-compatible API) or anything else for Claude.
fn key_file(app: &tauri::AppHandle, provider: Option<&str>) -> Result<PathBuf, String> {
    let name = if provider == Some("openai") { "openai-api-key" } else { "anthropic-api-key" };
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(name))
}

/// The key for AI commands: ANTHROPIC_API_KEY (or OPENAI_API_KEY) if set, else the one saved with
/// `set_ai_key`.
#[tauri::command]
fn ai_key(app: tauri::AppHandle, provider: Option<String>) -> Result<Option<String>, String> {
    let var = if provider.as_deref() == Some("openai") { "OPENAI_API_KEY" } else { "ANTHROPIC_API_KEY" };
    if let Ok(k) = std::env::var(var) {
        if !k.is_empty() {
            return Ok(Some(k));
        }
    }
    Ok(std::fs::read_to_string(key_file(&app, provider.as_deref())?)
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty()))
}

/// Save the key (readable by this user only), or forget it when empty.
#[tauri::command]
fn set_ai_key(app: tauri::AppHandle, key: String, provider: Option<String>) -> Result<(), String> {
    let path = key_file(&app, provider.as_deref())?;
    if key.trim().is_empty() {
        let _ = std::fs::remove_file(&path);
        return Ok(());
    }
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    use std::io::Write;
    opts.open(&path)
        .and_then(|mut f| f.write_all(key.trim().as_bytes()))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{font_files, w3d_arg};
    use std::path::PathBuf;

    #[test]
    fn finds_the_model_argument() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(w3d_arg(args(&["witness-3d", "--flag", "C:\\models\\Part.W3D"])), Some(PathBuf::from("C:\\models\\Part.W3D")));
        assert_eq!(w3d_arg(args(&["witness-3d", "notes.txt"])), None);
        assert_eq!(w3d_arg(args(&["part.w3d"])), None);
    }

    #[test]
    fn lists_truetype_fonts_by_name() {
        let dir = std::env::temp_dir().join(format!("w3d-fonts-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("truetype/sub")).unwrap();
        for f in ["truetype/Zed_Sans.ttf", "truetype/sub/alpha.TTF", "truetype/beta.otf", "Alpha.ttf", "notes.txt"] { std::fs::write(dir.join(f), "").unwrap() }
        let names: Vec<_> = font_files(&[dir.clone(), dir.join("missing")]).into_iter().map(|f| f.name).collect();
        assert_eq!(names, ["Alpha", "alpha", "Zed Sans"]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            register_thumbnails(app.handle());
            let model = Arc::new(api::start_with(startup_scene(app.handle()).ok()));
            let m = model.clone();
            let mr = model.clone();
            // Without the port (another copy running, say) the app still works, minus the bridge.
            let net = network_settings(app.handle());
            let bridge = net
                .bridge
                .then(|| {
                    bridge::Bridge::start(net.port, Arc::new(move || api::scene(&m)))
                        .map_err(|e| eprintln!("Blender bridge off: {e}"))
                        .ok()
                        .inspect(|b| {
                            b.on_refacet(api::bridge_refacet(mr));
                            // Outbox uploads become bodies in the UI, which runs PolySplines.
                            use tauri::Emitter;
                            let h = app.handle().clone();
                            b.on_put(Arc::new(move |request, put| {
                                let _ = h.emit("bridge-put", serde_json::json!({ "request": request, "put": put }));
                            }));
                        })
                })
                .flatten();
            app.manage(Model(model));
            app.manage(bridge);
            app.manage(StartupFile(Mutex::new(w3d_arg(std::env::args()))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scene,
            preview_extrude,
            commit_extrude,
            preview_blend,
            commit_blend,
            preview_form,
            commit_form,
            preview_poly_splines,
            commit_poly_splines,
            read_dxf,
            read_image,
            read_import,
            preview_offset,
            commit_offset,
            replace_curves,
            preview_cut,
            commit_cut,
            commit_retrim,
            preview_imprint,
            commit_imprint,
            preview_offset_edges,
            preview_isoparam_split,
            commit_isoparam_split,
            commit_offset_edges,
            preview_patch,
            commit_patch,
            preview_loft_sheet,
            commit_loft_sheet,
            preview_join_sheets,
            commit_join_sheets,
            commit_unjoin,
            preview_match_faces,
            commit_match_faces,
            commit_raise_faces,
            commit_nominal_faces,
            commit_subdivide_faces,
            preview_move_faces,
            commit_move_faces,
            preview_move_face_poles,
            commit_move_face_poles,
            preview_rebuild_faces,
            commit_rebuild_faces,
            preview_extend_sheet,
            commit_extend_sheet,
            preview_thicken,
            commit_thicken,
            edge_curvature,
            curve_regions,
            preview_spline_sheet,
            commit_spline_sheet,
            preview_untrim,
            commit_untrim,
            preview_unwrap,
            commit_unwrap,
            preview_pipe,
            commit_pipe,
            preview_bridge_surface,
            commit_bridge_surface,
            preview_sheet_bridge,
            commit_sheet_bridge,
            preview_project,
            preview_draft,
            commit_draft,
            mesh_bodies,
            write_export,
            hidden_lines,
            preview_remove_faces,
            commit_remove_faces,
            preview_refillet,
            commit_refillet,
            commit_unify,
            boundary_edges,
            fillet_faces,
            commit_reverse_sheets,
            preview_primitive,
            commit_primitive,
            preview_shell,
            commit_shell,
            preview_mirror,
            commit_mirror,
            preview_array,
            commit_array,
            face_surfaces,
            face_poles,
            face_uvn,
            edge_faces,
            preview_deform,
            commit_deform,
            preview_place,
            commit_place,
            copy_bodies,
            share_clipboard,
            shared_clipboard,
            load_clipboard,
            set_mesh_quality,
            commit_motion,
            commit_stretch,
            delete_bodies,
            adopt_body,
            duplicate_bodies,
            curves,
            add_curves,
            join_curves,
            delete_items,
            preview_boolean,
            commit_boolean,
            undo,
            redo,
            new_document,
            save,
            app_state,
            set_app_state,
            open,
            append_file,
            startup_file,
            save_startup_scene,
            backup_save,
            backup_list,
            backup_open,
            backup_discard,
            reveal_path,
            mcp_server_path,
            reveal_backups,
            network_prefs,
            set_network_prefs,
            system_fonts,
            read_font,
            reset_startup_scene,
            mark_asset,
            asset_data,
            put_asset_data,
            list_assets,
            insert_asset,
            delete_asset,
            new_window,
            import_step,
            export_step,
            bridge_changed,
            bridge_status,
            bridge_put_done,
            commit_outbox,
            ai_key,
            set_ai_key,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Witness 3D")
        .run(|_app, _event| {
            // A clean exit takes this run's backups with it; a crash leaves them to recover.
            if let tauri::RunEvent::Exit = _event {
                if let Ok(dir) = backup_dir(_app) { backup::clear_own(&dir, std::process::id()) }
            }
            // macOS hands double-clicked files over as an event rather than as arguments: keep the
            // first for start-up, and tell a running window to open it.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                use tauri::Emitter;
                let path = urls.iter().filter_map(|u| u.to_file_path().ok()).find(|p| w3d_arg(["".into(), p.to_string_lossy().into()]).is_some());
                if let Some(path) = path {
                    if let Some(file) = _app.try_state::<StartupFile>() { if let Ok(mut f) = file.0.lock() { *f = Some(path.clone()) } }
                    let _ = _app.emit("open-file", path);
                }
            }
        });
}

/// Explorer thumbnails for .w3d files (Windows): the bundled handler registers itself, for this
/// user when the machine-wide keys can't be written, so both installers get it. Quiet and in the
/// background; without it files just show the app's icon.
#[cfg(windows)]
fn register_thumbnails(app: &tauri::AppHandle) {
    use std::os::windows::process::CommandExt;
    let Ok(dir) = app.path().resource_dir() else { return };
    let dll = dir.join("w3d_thumbnail.dll");
    if !dll.exists() { return }
    std::thread::spawn(move || {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("regsvr32").arg("/s").arg(&dll).creation_flags(CREATE_NO_WINDOW).status();
    });
}

#[cfg(not(windows))]
fn register_thumbnails(_app: &tauri::AppHandle) {}
