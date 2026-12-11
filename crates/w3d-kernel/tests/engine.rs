//! The engine's scheduling, with a stand-in kernel so it runs in every build.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use glam::DVec3;
use w3d_kernel::engine::Engine;
use w3d_kernel::*;

struct NoKernel;
impl Kernel for NoKernel {
    type Solid = ();
    fn box_from_corners(&self, _: DVec3, _: DVec3) {}
    fn extrude(&self, _: &Profile, _: &Frame, _: &w3d_kernel::Extent) -> Result<(), KernelError> { Ok(()) }
    fn extrude_face(&self, _: &(), _: u32, _: &w3d_kernel::Extent) -> Result<(), KernelError> { Ok(()) }
    fn boolean(&self, _: &(), _: &(), _: BooleanOp) -> Result<Traced<()>, KernelError> { Ok(Traced { solid: (), history: History::default() }) }
    fn solid_count(&self, _: &()) -> usize { 1 }
    fn face_count(&self, _: &()) -> usize { 6 }
    fn edge_count(&self, _: &()) -> usize { 12 }
    fn blend(&self, _: &(), _: &[u32], _: f64, _: Blend, _: f64, _: &[w3d_kernel::blend::VariablePoint]) -> Result<Traced<()>, KernelError> { Ok(Traced { solid: (), history: History::default() }) }
    fn transform(&self, _: &(), _: &Motion) {}
    fn is_valid(&self, _: &()) -> bool { true }
    fn tessellate(&self, _: &(), _: f64) -> Result<Tessellation, KernelError> { Ok(Tessellation::default()) }
    fn write_step(&self, _: &(), _: &std::path::Path) -> Result<(), KernelError> { Ok(()) }
    fn read_step(&self, _: &std::path::Path) -> Result<(), KernelError> { Ok(()) }
    fn native_format(&self) -> &'static str { "none" }
    fn to_native(&self, _: &()) -> Result<String, KernelError> { Ok("()".into()) }
    fn from_native(&self, _: &str) -> Result<(), KernelError> { Ok(()) }
    fn subdivide_cage(&self, _: &SubdCage, _: &SubdivOptions) -> Result<SubdivResult<()>, KernelError> { Ok(SubdivResult { mesh: (vec![], vec![]), patches: vec![], solid: Some(()) }) }
    fn cage_to_solid(&self, _: &SubdCage, _: &SubdivOptions) -> Result<(), KernelError> { Ok(()) }
}

#[test]
fn queued_previews_collapse_to_the_newest() {
    let engine = Arc::new(Engine::new(|| NoKernel));
    let ran = Arc::new(Mutex::new(Vec::new()));

    // Keep the engine busy while five drags arrive.
    let busy = { let e = engine.clone(); thread::spawn(move || e.call(|_| thread::sleep(Duration::from_millis(100)))) };
    thread::sleep(Duration::from_millis(20));
    let drags: Vec<_> = (1..=5).map(|i| {
        let (e, r) = (engine.clone(), ran.clone());
        let h = thread::spawn(move || e.preview(move |_| r.lock().unwrap().push(i)));
        thread::sleep(Duration::from_millis(10));
        h
    }).collect();
    busy.join().unwrap();
    let answers: Vec<_> = drags.into_iter().map(|h| h.join().unwrap()).collect();

    assert_eq!(*ran.lock().unwrap(), vec![5], "only the last drag was computed");
    assert_eq!(answers.iter().filter(|a| a.is_some()).count(), 1);
}

#[test]
fn calls_run_in_order_and_see_the_document() {
    let engine = Engine::new(|| NoKernel);
    let id = engine.call(|doc| doc.add(()));
    assert_eq!(engine.call(|doc| doc.ids()), vec![id]);
    assert!(engine.call(|doc| doc.undo()));
    assert!(engine.call(|doc| doc.ids().is_empty()));
    assert_eq!(engine.preview(|doc| doc.ids().len()), Some(0), "a lone preview runs");
}

#[test]
fn native_files_keep_ids_and_refuse_what_they_cannot_read() {
    use w3d_kernel::document::Document;
    let mut doc = Document::new(NoKernel);
    doc.add(());
    let b = doc.add(());
    doc.remove(1);
    let text = file::write(&doc).unwrap();

    let mut other = Document::new(NoKernel);
    file::read(&mut other, &text).unwrap();
    assert_eq!(other.ids(), vec![b]);
    assert!(!other.undo(), "history restarts at the opened state");
    assert_eq!(other.add(()), b + 1, "ids continue after the saved ones");

    let newer = text.replace("\"version\":1", "\"version\":2");
    assert!(file::read(&mut other, &newer).unwrap_err().to_string().contains("newer"));
    let other_kernel = text.replace("\"encoding\":\"none\"", "\"encoding\":\"occt-brep\"");
    assert!(file::read(&mut other, &other_kernel).is_err());
    assert!(file::read(&mut other, "{}").is_err());
}

#[test]
fn blend_checks_its_inputs_before_the_kernel() {
    let k = NoKernel;
    let p = |edges: Vec<u32>, size| BlendParams { edges, size, kind: Blend::Fillet, angle: w3d_kernel::blend::EQUAL, variable: vec![], shape: w3d_kernel::blend::FilletShape::Round, tension: 0.5, limits: vec![], yblend: false };
    assert!(blend(&k, &(), &p(vec![0, 1], 2.0)).is_ok());
    assert!(matches!(blend(&k, &(), &p(vec![], 2.0)), Err(KernelError::Invalid(_))));
    assert!(matches!(blend(&k, &(), &p(vec![0], 0.0)), Err(KernelError::Invalid(_))));
    assert!(matches!(blend(&k, &(), &p(vec![0], f64::NAN)), Err(KernelError::Invalid(_))));
    assert!(matches!(blend(&k, &(), &p(vec![12], 1.0)), Err(KernelError::Invalid(_))));
}

#[test]
fn native_files_carry_the_apps_own_state() {
    use w3d_kernel::document::Document;
    let mut doc = Document::new(NoKernel);
    doc.add(());
    let plain = file::write(&doc).unwrap();
    assert!(!plain.contains("\"app\""), "no state, no entry");
    doc.app_state = Some(serde_json::json!({ "organise": { "locked": [1] } }));
    let text = file::write(&doc).unwrap();

    let mut other = Document::new(NoKernel);
    file::read(&mut other, &text).unwrap();
    assert_eq!(other.app_state.as_ref().unwrap()["organise"]["locked"][0], 1);
    file::read(&mut other, &plain).unwrap();
    assert!(other.app_state.is_none(), "a file without it clears it");
}

#[test]
fn a_preview_picture_goes_near_the_top_of_the_file() {
    use w3d_kernel::document::Document;
    let mut doc = Document::new(NoKernel);
    doc.add(());
    doc.app_state = Some(serde_json::json!({ "preview": "data:image/png;base64,iVBORw0KGgo=", "planes": [] }));
    let text = file::write(&doc).unwrap();
    assert!(text.starts_with("{\"format\":\"witness3d\",\"version\":1,\"preview\":\"data:image/png;base64,"), "{}", &text[..80]);
    assert_eq!(file::preview_base64(&text[..100]), Some("iVBORw0KGgo="));
    let mut other = Document::new(NoKernel);
    file::read(&mut other, &text).unwrap();
    assert!(other.app_state.as_ref().unwrap().get("preview").is_none(), "kept once, at the top");
    // Anything but a PNG data URL is left out.
    doc.app_state = Some(serde_json::json!({ "preview": "javascript:1" }));
    let odd = file::write(&doc).unwrap();
    assert!(!odd.contains("preview"));
    assert_eq!(file::preview_base64(&odd), None);
}

#[test]
fn append_adds_a_files_bodies_with_new_ids_in_one_undo_step() {
    use w3d_kernel::document::Document;
    let mut saved = Document::new(NoKernel);
    saved.add(());
    saved.add(());
    let text = file::write(&saved).unwrap();

    let mut doc = Document::new(NoKernel);
    let own = doc.add(());
    let (bodies, curves) = file::append(&mut doc, &text).unwrap();
    assert_eq!(bodies, vec![own + 1, own + 2], "new ids after the document's own");
    assert!(curves.is_empty());
    assert_eq!(doc.ids().len(), 3);
    assert!(doc.undo());
    assert_eq!(doc.ids(), vec![own], "one undo takes the appended bodies away");
    assert!(file::append(&mut doc, "{}").is_err());
    assert_eq!(doc.ids(), vec![own], "a file that cannot be read changes nothing");
}
