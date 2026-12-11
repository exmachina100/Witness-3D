//! The remakes behind live links: a trimmed sheet cut again where its cutter is now, a crossing-sheet
//! bridge made again in its own body, and the seams of a fillet preview measured before it is
//! committed. Units are mm.

#![cfg(feature = "occt")]

use glam::DVec3;
use w3d_kernel::blend::{BlendParams, FilletShape, EQUAL};
use w3d_kernel::document::{Document, ToolPlane, Tools};
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

/// A flat bicubic sheet over x 0..20, z 0..10.
fn flat() -> Vec<f64> {
    let mut d = vec![3.0, 3.0, 4.0, 4.0, 8.0, 8.0];
    d.extend([0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0]);
    d.extend([0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0]);
    for i in 0..4 { for j in 0..4 { d.extend([i as f64 * 20.0 / 3.0, 0.0, j as f64 * 10.0 / 3.0]); } }
    d
}

fn plane(x: f64) -> Tools {
    Tools { plane: Some(ToolPlane { origin: [x, 0.0, 0.0], normal: [1.0, 0.0, 0.0] }), ..Tools::default() }
}

/// The least and greatest x of a body.
fn span(doc: &Document<Occt>, id: u32) -> (f64, f64) {
    let t = doc.kernel.tessellate(doc.get(id).unwrap(), 0.01).unwrap();
    t.positions.iter().fold((f64::MAX, f64::MIN), |(lo, hi), p| (lo.min(p[0]), hi.max(p[0])))
}

fn close(a: f64, b: f64) { assert!((a - b).abs() < 1e-3, "{a} is not {b}") }

#[test]
fn a_sheet_of_one_face_is_cut_and_cut_again_where_the_cutter_is_now() {
    let mut doc = Document::new(Occt);
    let sheet = doc.add(doc.kernel.spline_sheet(&flat()).unwrap());
    // Cut at x = 8: the larger piece (8..20) keeps the sheet's body.
    let ids = doc.commit_cut(&[sheet], &[], &plane(8.0)).unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(ids[0], sheet);
    let (lo, hi) = span(&doc, sheet);
    close(lo, 8.0);
    close(hi, 20.0);
    let (lo, hi) = span(&doc, ids[1]);
    close(lo, 0.0);
    close(hi, 8.0);

    // The cutter moved to x = 12: each piece is made whole and cut there, and stays on its side.
    assert_eq!(doc.commit_retrim(sheet, &[], &plane(12.0), DVec3::new(14.0, 0.0, 5.0)).unwrap(), sheet);
    let (lo, hi) = span(&doc, sheet);
    close(lo, 12.0);
    close(hi, 20.0);
    doc.commit_retrim(ids[1], &[], &plane(12.0), DVec3::new(4.0, 0.0, 5.0)).unwrap();
    let (lo, hi) = span(&doc, ids[1]);
    close(lo, 0.0);
    close(hi, 12.0);

    // A cutter that misses the sheet changes nothing.
    assert!(doc.commit_retrim(sheet, &[], &plane(40.0), DVec3::new(14.0, 0.0, 5.0)).is_err());
    let (lo, _) = span(&doc, sheet);
    close(lo, 12.0);
}

#[test]
fn a_remade_bridge_keeps_its_body() {
    let mut doc = Document::new(Occt);
    let a = doc.add(doc.kernel.plane_sheet(DVec3::ZERO, DVec3::Z, 10.0).unwrap());
    let b = doc.add(doc.kernel.plane_sheet(DVec3::new(3.0, 0.0, 0.0), DVec3::X, 10.0).unwrap());
    let (shown, bridge) = doc.commit_sheet_bridge_replacing(None, a, b, 2.0, false, [false, false], 3).unwrap();
    let bridge = bridge.expect("with the walls left alone the bridge is a body of its own");
    assert_eq!(shown, bridge);
    let n = doc.ids().len();

    let (_, again) = doc.commit_sheet_bridge_replacing(Some(bridge), a, b, 1.0, false, [false, false], 3).unwrap();
    assert_eq!(again, Some(bridge));
    assert_eq!(doc.ids().len(), n);

    // Trimmed walls take the bridge into them: there is no body to remake, and nothing changes.
    assert!(doc.commit_sheet_bridge_replacing(Some(bridge), a, b, 1.0, false, [false, false], 0).is_err());
    assert_eq!(doc.ids().len(), n);
    assert!(doc.get(b).is_some());
}

#[test]
fn the_seams_of_a_fillet_preview_can_be_measured() {
    let mut doc = Document::new(Occt);
    let block = doc.add(doc.kernel.box_from_corners(DVec3::ZERO, DVec3::new(40.0, 30.0, 20.0)));
    assert!(doc.preview_edge_curvature(block, 0, 8).is_err(), "no preview yet");
    let before = doc.kernel.tessellate(doc.get(block).unwrap(), 0.01).unwrap().edges.len();
    let p = BlendParams { edges: vec![0], size: 3.0, kind: Blend::Fillet, angle: EQUAL, variable: vec![], shape: FilletShape::Round, tension: 0.5, limits: vec![], yblend: false };
    let shown = doc.preview_blend(block, &p).unwrap();
    let after = doc.kernel.tessellate(&shown, 0.01).unwrap().edges.len();
    assert!(after > before);
    doc.ghosts.insert(block, shown);
    // Every edge of the preview answers, the round's rails among them.
    for e in 0..after as u32 {
        assert_eq!(doc.preview_edge_curvature(block, e, 8).unwrap().len(), 9);
    }
    // The document's own body is as it was.
    assert_eq!(doc.kernel.tessellate(doc.get(block).unwrap(), 0.01).unwrap().edges.len(), before);
}

#[test]
fn a_sheet_of_two_faces_is_cut_into_sheets() {
    let mut doc = Document::new(Occt);
    let half = |x0: f64| {
        let mut d = flat();
        for k in 0..16 { let i = 22 + 3 * k; d[i] = x0 + d[i] / 2.0; }
        doc.kernel.spline_sheet(&d).unwrap()
    };
    let (a, b) = (half(0.0), half(10.0));
    let sheet = doc.add(doc.kernel.join_sheets(&[&a, &b]).unwrap());
    assert_eq!(doc.kernel.face_count(doc.get(sheet).unwrap()), 2);
    // The plane z = 4 crosses both faces: two sheets of two faces each.
    let across = Tools { plane: Some(ToolPlane { origin: [0.0, 0.0, 4.0], normal: [0.0, 0.0, 1.0] }), ..Tools::default() };
    let ids = doc.commit_cut(&[sheet], &[], &across).unwrap();
    assert_eq!(ids.len(), 2);
    for &id in &ids { assert_eq!(doc.kernel.face_count(doc.get(id).unwrap()), 2) }
    // The plane x = 4 crosses the first face only: 0..4 alone, the rest still joined.
    doc.undo();
    let ids = doc.commit_cut(&[sheet], &[], &plane(4.0)).unwrap();
    let mut n: Vec<usize> = ids.iter().map(|&id| doc.kernel.face_count(doc.get(id).unwrap())).collect();
    n.sort();
    assert_eq!(n, vec![1, 2]);
}
