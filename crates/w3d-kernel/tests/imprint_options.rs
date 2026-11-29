//! Imprint Curve Body's options: Normal or Vector, Bidirectional, Hide Occlusion and Completion.
#![cfg(feature = "occt")]

use glam::DVec3;
use w3d_kernel::document::{Document, Projection, Tools};
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

/// A block x −40..40, y 0..30, z −25..25, and a line drawn at height `y` from (x0, z) to (x1, z),
/// its plane facing +y.
fn setup(y: f64, x0: f64, x1: f64, z: f64) -> (Document<Occt>, document::BodyId, CurveId) {
    let mut doc = Document::new(Occt);
    let block = doc.add(doc.kernel.box_from_corners(DVec3::new(-40.0, 0.0, -25.0), DVec3::new(40.0, 30.0, 25.0)));
    doc.clear_history();
    // Plane coordinates: x along x, the second along normal × x = −z.
    let line = doc.commit_curves(vec![Curve { origin: [0.0, y, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 1.0, 0.0], shape: CurveShape::Polyline { points: vec![[x0, -z], [x1, -z]], closed: false } }]).unwrap()[0];
    (doc, block, line)
}

fn faces(doc: &Document<Occt>, b: document::BodyId) -> usize { doc.kernel.face_count(doc.get(b).unwrap()) }

#[test]
fn normal_goes_forwards_only_unless_bidirectional() {
    // Drawn above the block facing up, along z through x = 10: forwards misses the block.
    let (mut doc, block, _) = setup(40.0, 0.0, 0.0, 0.0);
    let across = doc.commit_curves(vec![Curve { origin: [0.0, 40.0, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 1.0, 0.0], shape: CurveShape::Polyline { points: vec![[10.0, -100.0], [10.0, 100.0]], closed: false } }]).unwrap()[0];
    assert!(doc.preview_imprint_with(block, &[], &[across], &Tools::default(), Some(&Projection::default())).is_err());
    let both = Projection { both: true, ..Projection::default() };
    doc.commit_imprint_with(block, &[], &[across], &Tools::default(), false, Some(&both)).unwrap();
    assert_eq!(faces(&doc, block), 10, "top, bottom, front and back split");
}

#[test]
fn vector_with_hide_occlusion_imprints_only_what_is_seen() {
    let (mut doc, block, _) = setup(40.0, 0.0, 0.0, 0.0);
    let across = doc.commit_curves(vec![Curve { origin: [0.0, 40.0, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 1.0, 0.0], shape: CurveShape::Polyline { points: vec![[10.0, -100.0], [10.0, 100.0]], closed: false } }]).unwrap()[0];
    let down = Projection { dir: Some([0.0, -1.0, 0.0]), both: true, hide: false, complete: false, connect: false };
    let all = doc.preview_imprint_with(block, &[], &[across], &Tools::default(), Some(&down)).unwrap();
    assert_eq!(doc.kernel.face_count(&all.solid), 10, "seen or not, every face crossed");
    let seen = Projection { hide: true, ..down };
    doc.commit_imprint_with(block, &[], &[across], &Tools::default(), false, Some(&seen)).unwrap();
    assert_eq!(faces(&doc, block), 7, "only the top is split");
}

#[test]
fn completion_edge_carries_short_curves_on_across_the_face() {
    // A short line in the middle of the top, x −10..10 at z = 0.
    let (mut doc, block, line) = setup(40.0, -10.0, 10.0, 0.0);
    let down = Projection { dir: Some([0.0, -1.0, 0.0]), both: true, hide: true, complete: false, connect: false };
    let edges = |doc: &Document<Occt>| doc.kernel.edge_count(doc.get(block).unwrap());
    let before = edges(&doc);
    let none = doc.preview_imprint_with(block, &[], &[line], &Tools::default(), Some(&down)).unwrap();
    assert_eq!(doc.kernel.face_count(&none.solid), 6, "None leaves the edge inside the face");
    assert!(doc.kernel.edge_count(&none.solid) > before);
    let edge = Projection { complete: true, ..down };
    doc.commit_imprint_with(block, &[], &[line], &Tools::default(), false, Some(&edge)).unwrap();
    assert_eq!(faces(&doc, block), 7, "Edge carries it on until the top is split in two");
}

#[test]
fn hide_occlusion_leaves_flat_faces_seen_edge_on() {
    // Drawn on the top itself: carried on, it runs past the top's edges and down the sides, which
    // looking straight down are seen edge-on and so stay whole.
    let (mut doc, block, line) = setup(30.0, -10.0, 10.0, 0.0);
    let down = Projection { dir: Some([0.0, -1.0, 0.0]), both: true, hide: true, complete: true, connect: false };
    doc.commit_imprint_with(block, &[], &[line], &Tools::default(), false, Some(&down)).unwrap();
    assert_eq!(faces(&doc, block), 7);
}

#[test]
fn completion_boundary_carries_curves_on_only_until_they_meet() {
    // On the top: a line x −10..10 at z = 0 and one x = 15, z 5..20, stopping short of each other.
    let (mut doc, block, line) = setup(40.0, -10.0, 10.0, 0.0);
    let other = doc.commit_curves(vec![Curve { origin: [0.0, 40.0, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 1.0, 0.0], shape: CurveShape::Polyline { points: vec![[15.0, -5.0], [15.0, -20.0]], closed: false } }]).unwrap()[0];
    let edge = Projection { dir: Some([0.0, -1.0, 0.0]), both: true, hide: true, complete: true, connect: false };
    let crossed = doc.preview_imprint_with(block, &[], &[line, other], &Tools::default(), Some(&edge)).unwrap();
    assert_eq!(doc.kernel.face_count(&crossed.solid), 9, "Edge carries both across the whole top, in four");
    // Boundary: the first runs on to the second (x = 15) and out to the left edge, the second down
    // to the first (z = 0) and out to the back edge: the top in two, a corner cut off.
    let boundary = Projection { connect: true, ..edge };
    doc.commit_imprint_with(block, &[], &[line, other], &Tools::default(), false, Some(&boundary)).unwrap();
    assert_eq!(faces(&doc, block), 7);
    // Twelve edges, the two lines in three pieces each (the curve and its two runs on), and the
    // left and back edges split where they end: 20. The first run right across alone would make 17.
    assert_eq!(doc.kernel.edge_count(doc.get(block).unwrap()), 20);
}

#[test]
fn complete_edge_carries_a_sheet_tool_on_through_the_target() {
    // A sheet standing in x = 0, y 10..40 and z −10..10: it pokes out of the block's top, where it
    // meets only a short line in the middle of it.
    let mut doc = Document::new(Occt);
    let block = doc.add(doc.kernel.box_from_corners(DVec3::new(-40.0, 0.0, -25.0), DVec3::new(40.0, 30.0, 25.0)));
    let c = [DVec3::new(0.0, 10.0, -10.0), DVec3::new(0.0, 10.0, 10.0), DVec3::new(0.0, 40.0, 10.0), DVec3::new(0.0, 40.0, -10.0)];
    let sheet = doc.add(doc.kernel.patch(&[Path::Polyline { points: c.to_vec(), closed: true }], &[]).unwrap());
    doc.clear_history();
    let plain = Tools { bodies: vec![sheet], ..Tools::default() };
    let none = doc.preview_imprint_with(block, &[], &[], &plain, None).map(|t| doc.kernel.face_count(&t.solid));
    assert!(none.as_ref().map_or(true, |&n| n == 6), "None leaves the line inside the top: {none:?}");
    // Edge: the sheet runs on down and out to both sides through the block (its top edge points
    // away and stays), so the top, bottom, front and back are all split.
    let complete = Tools { complete: true, ..plain };
    doc.commit_imprint_with(block, &[], &[], &complete, false, None).unwrap();
    assert_eq!(faces(&doc, block), 10);
    assert_eq!(doc.kernel.face_count(doc.get(sheet).unwrap()), 1, "the sheet itself is left as it was");
}
