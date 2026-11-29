//! Extrude's Freestyle (F) and Individual (I) options (Plasticity manual, solid/extrude). Units are mm.

#![cfg(feature = "occt")]

use glam::DVec3;
use w3d_kernel::extrude::{extrude, tool, ExtrudeParams, ExtrudeResult, Operation};
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

fn volume(k: &Occt, s: &<Occt as Kernel>::Solid) -> f64 { k.tessellate(s, 0.001).unwrap().volume() }
fn bounds(k: &Occt, s: &<Occt as Kernel>::Solid) -> (DVec3, DVec3) {
    let t = k.tessellate(s, 0.001).unwrap();
    t.positions.iter().map(|p| DVec3::from_array(*p)).fold((DVec3::splat(f64::MAX), DVec3::splat(f64::MIN)), |(lo, hi), p| (lo.min(p), hi.max(p)))
}
/// A 10 × 10 square on the ground, extruded `distance`, optionally along `direction`.
fn square(distance: f64, direction: Option<DVec3>) -> ExtrudeParams {
    ExtrudeParams {
        profile: Profile::rectangle(10.0, 10.0),
        frame: Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z),
        distance, back: 0.0, angle: 0.0, thickness: 0.0,
        outer: 0.0,
        operation: Operation::NewBody, face: None, direction, more_faces: vec![], individual: false, more_regions: vec![],
    }
}
/// The numbered faces of a 20 mm cube from the origin whose normals are `n`.
fn face(k: &Occt, s: &<Occt as Kernel>::Solid, n: DVec3) -> u32 {
    (0..k.face_count(s) as u32).find(|&f| k.face_normal(s, f).is_some_and(|m| m.dot(n) > 0.99)).unwrap()
}

#[test]
fn freestyle_leans_the_extrude_along_its_direction() {
    let k = Occt;
    // 10 along (1, 0, 1)/√2: a slanted prism, its volume base × height.
    let s = tool(&k, None, &square(10.0, Some(DVec3::new(1.0, 0.0, 1.0)))).unwrap();
    assert!(k.is_valid(&s));
    let h = 10.0 / 2f64.sqrt();
    assert!((volume(&k, &s) - 100.0 * h).abs() < 1e-6, "volume {}", volume(&k, &s));
    let (lo, hi) = bounds(&k, &s);
    assert!((hi.z - h).abs() < 1e-6 && (hi.x - (5.0 + h)).abs() < 1e-6 && (lo.x + 5.0).abs() < 1e-6);
    assert!(tool(&k, None, &square(10.0, Some(DVec3::ZERO))).is_err());
}

#[test]
fn freestyle_into_the_body_cuts() {
    let k = Occt;
    let cube = k.box_from_corners(DVec3::ZERO, DVec3::splat(20.0));
    let top = face(&k, &cube, DVec3::Z);
    // Down and sideways from the top face: inward, so Auto cuts.
    let p = ExtrudeParams { operation: Operation::Auto, face: Some(top), direction: Some(DVec3::new(0.5, 0.0, -1.0)), ..square(5.0, None) };
    let ExtrudeResult::Replace { solid, op, .. } = extrude(&k, Some(&cube), &p).unwrap() else { panic!("expected a cut") };
    assert_eq!(op, BooleanOp::Difference);
    assert!(volume(&k, &solid) < 8000.0 - 1.0);
}

#[test]
fn individual_takes_each_face_along_its_own_normal() {
    let k = Occt;
    let cube = k.box_from_corners(DVec3::ZERO, DVec3::splat(20.0));
    let (top, side) = (face(&k, &cube, DVec3::Z), face(&k, &cube, DVec3::X));
    let both = |individual| ExtrudeParams { operation: Operation::Auto, face: Some(top), more_faces: vec![side], individual, ..square(5.0, None) };
    // Individual: a slab on top and one on the +X side.
    let ExtrudeResult::Replace { solid, .. } = extrude(&k, Some(&cube), &both(true)).unwrap() else { panic!("expected a join") };
    assert!((volume(&k, &solid) - (8000.0 + 2.0 * 400.0 * 5.0)).abs() < 1e-3, "volume {}", volume(&k, &solid));
    let (_, hi) = bounds(&k, &solid);
    assert!((hi.z - 25.0).abs() < 1e-6 && (hi.x - 25.0).abs() < 1e-6);
    // Direct: both along the top face's normal, which the side face lies along, so it is refused.
    let e = extrude(&k, Some(&cube), &both(false)).err().unwrap().to_string();
    assert!(e.contains("Individual"), "{e}");
}

#[test]
fn several_regions_extrude_together_with_holes_cut() {
    let k = Occt;
    let ground = Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z);
    // A 10 × 10 square with a 4 × 4 hole, and a separate 2 × 2 square beside it, all 5 up.
    let mut p = square(5.0, None);
    p.more_regions = vec![
        (Profile::rectangle(4.0, 4.0), ground, true),
        (Profile::Polygon(vec![(10.0, 0.0), (12.0, 0.0), (12.0, 2.0), (10.0, 2.0)]), ground, false),
    ];
    let s = tool(&k, None, &p).unwrap();
    assert!(k.is_valid(&s));
    assert_eq!(k.solid_count(&s), 2);
    assert!((volume(&k, &s) - 5.0 * (100.0 - 16.0 + 4.0)).abs() < 1e-6, "volume {}", volume(&k, &s));
}

/// A D as a font draws it: a closed degree-2 NURBS, the stem straight, the bowl two quadratic
/// pieces, with corners (doubled knots) at each on-curve point; `dx` moves it along x.
fn letter_d(dx: f64) -> Profile {
    let on = |x: f64, y: f64| (x + dx, y);
    let poles = vec![on(0.0, 0.0), on(0.0, 5.0), on(0.0, 10.0), on(2.0, 10.0), on(4.0, 10.0), on(8.0, 10.0), on(8.0, 5.0), on(8.0, 0.0), on(4.0, 0.0), on(2.0, 0.0), on(0.0, 0.0)];
    let k = 5.0;
    let mut knots = vec![0.0; 3];
    for i in 1..5 { knots.extend([i as f64 / k; 2]) }
    knots.extend([1.0; 3]);
    Profile::Nurbs { degree: 2, weights: vec![1.0; poles.len()], poles, knots }
}

#[test]
fn letters_with_corners_join_and_mesh() {
    let k = Occt;
    let ground = Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z);
    // Two overlapping Ds: OpenCascade's union fails when each side is one creased face.
    let mut p = square(2.0, None);
    p.profile = letter_d(0.0);
    p.more_regions = vec![(letter_d(5.0), ground, false)];
    let s = tool(&k, None, &p).unwrap();
    assert!(k.is_valid(&s));
    assert_eq!(k.solid_count(&s), 1);
    assert!(k.tessellate(&s, 0.01).is_ok());
    // Each piece is a face of its own: three straight runs and two curves, and the ends.
    let one = tool(&k, None, &ExtrudeParams { profile: letter_d(0.0), ..square(2.0, None) }).unwrap();
    assert_eq!(k.face_count(&one), 2 + 5);
}

#[test]
fn a_curved_face_extrudes_along_a_direction_and_joins() {
    let k = Occt;
    let cyl = w3d_kernel::solids::primitive(&k, &Primitive::Cylinder { frame: Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z), radius: 5.0, height: 10.0 }).unwrap();
    let planes = k.tessellate(&cyl, 0.01).unwrap().face_planes;
    let side = planes.iter().position(|p| p.is_none()).expect("a curved side") as u32;
    let p = ExtrudeParams {
        profile: Profile::rectangle(1.0, 1.0), frame: Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z),
        distance: 3.0, back: 0.0, angle: 0.0, thickness: 0.0,
        outer: 0.0,
        operation: Operation::Auto, face: Some(side), direction: Some(DVec3::X), more_faces: vec![], individual: false, more_regions: vec![],
    };
    let before = volume(&k, &cyl);
    match extrude(&k, Some(&cyl), &p).unwrap() {
        ExtrudeResult::Replace { solid, .. } => assert!(volume(&k, &solid) > before + 1.0),
        _ => panic!("a curved face pulled out joins its body"),
    }
}

/// Two 20 mm cubes side by side (x 0..20 and 30..50) and a 50 × 10 square under both, z from 20.
fn two_cubes() -> (w3d_kernel::document::Document<Occt>, u32, u32, ExtrudeParams) {
    let mut doc = w3d_kernel::document::Document::new(Occt);
    let a = doc.add(doc.kernel.box_from_corners(DVec3::ZERO, DVec3::splat(20.0)));
    let b = doc.add(doc.kernel.box_from_corners(DVec3::new(30.0, 0.0, 0.0), DVec3::new(50.0, 20.0, 20.0)));
    doc.clear_history();
    let p = ExtrudeParams { profile: Profile::rectangle(50.0, 10.0), frame: Frame::new(DVec3::new(25.0, 10.0, 20.0), DVec3::X, DVec3::Z), operation: Operation::Auto, ..square(-5.0, None) };
    (doc, a, b, p)
}

#[test]
fn an_extrude_cuts_every_target_it_reaches() {
    let (mut doc, a, b, p) = two_cubes();
    // Pushed 5 in across both cubes: each loses a 20 × 10 × 5 slot (1000 mm³), each its own body.
    assert_eq!(doc.commit_extrude_many(Some(a), &[b], &p).unwrap(), a);
    let v = |id| volume(&doc.kernel, doc.get(id).unwrap());
    assert!((v(a) - 7000.0).abs() < 1e-6 && (v(b) - 7000.0).abs() < 1e-6, "{} {}", v(a), v(b));
    assert_eq!(doc.ids().len(), 2);
    assert!(doc.undo());
    assert!((volume(&doc.kernel, doc.get(b).unwrap()) - 8000.0).abs() < 1e-6, "one undo step");
    // A target the cut misses is left as it is.
    let far = doc.add(doc.kernel.box_from_corners(DVec3::new(0.0, 100.0, 0.0), DVec3::new(10.0, 110.0, 10.0)));
    doc.commit_extrude_many(Some(a), &[far], &p).unwrap();
    assert!((volume(&doc.kernel, doc.get(far).unwrap()) - 1000.0).abs() < 1e-6);
}

#[test]
fn an_extrude_pulled_out_joins_every_target_into_the_first() {
    let (mut doc, a, b, p) = two_cubes();
    // Pulled 5 out: the slab bridges the cubes, and both join it in one body.
    let p = ExtrudeParams { distance: 5.0, ..p };
    assert_eq!(doc.commit_extrude_many(Some(a), &[b], &p).unwrap(), a);
    assert_eq!(doc.ids(), vec![a]);
    let s = doc.get(a).unwrap();
    assert_eq!(doc.kernel.solid_count(s), 1);
    assert!((volume(&doc.kernel, s) - (16000.0 + 50.0 * 10.0 * 5.0)).abs() < 1e-6, "{}", volume(&doc.kernel, s));
}

#[test]
fn a_region_and_a_curve_extrude_together_in_one_step() {
    // Plasticity's Extrude of a mixed selection: the region makes a solid, the curve a sheet.
    let mut doc = w3d_kernel::document::Document::new(Occt);
    let sq = Curve { origin: [0.0, 0.0, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 0.0, 1.0], shape: CurveShape::Polyline { points: vec![[-5.0, -5.0], [5.0, -5.0], [5.0, 5.0], [-5.0, 5.0]], closed: true } };
    let line = Curve { origin: [20.0, 0.0, 0.0], x: [1.0, 0.0, 0.0], normal: [0.0, 0.0, 1.0], shape: CurveShape::Polyline { points: vec![[0.0, 0.0], [10.0, 0.0]], closed: false } };
    let ids = doc.commit_curves(vec![sq, line]).unwrap();
    doc.clear_history();
    let p = doc.regions_params(ids[0], &[], &[], 10.0, Operation::NewBody).unwrap();
    doc.commit_extrude_mixed(None, &[], &p, &ids[1..], DVec3::Z).unwrap();
    assert_eq!(doc.ids().len(), 2);
    let mut kinds: Vec<bool> = doc.ids().iter().map(|id| doc.kernel.is_sheet(doc.get(*id).unwrap())).collect();
    kinds.sort();
    assert_eq!(kinds, vec![false, true], "a solid and a sheet");
    assert!(doc.undo());
    assert!(doc.ids().is_empty(), "one undo step");
}
