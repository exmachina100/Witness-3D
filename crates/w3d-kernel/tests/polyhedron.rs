//! Plain meshes from the Blender bridge's Outbox (Kernel::polyhedron) and the Outbox as one undo
//! step (Document::commit_incoming). The UI side is web/test/outbox.test.js. Units are mm.

#![cfg(feature = "occt")]

use w3d_kernel::document::Document;
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

/// A cube of side 2s as Kernel::polyhedron numbers, minus the faces `drop` names.
fn cube(s: f64, drop: usize) -> Vec<f64> {
    let mut d = vec![8.0];
    for x in [-s, s] { for y in [-s, s] { for z in [-s, s] { d.extend([x, y, z]) } } }
    let id = |x: usize, y: usize, z: usize| (x * 4 + y * 2 + z) as f64;
    let faces = [
        [id(0, 0, 0), id(0, 0, 1), id(0, 1, 1), id(0, 1, 0)], [id(1, 0, 0), id(1, 1, 0), id(1, 1, 1), id(1, 0, 1)],
        [id(0, 0, 0), id(1, 0, 0), id(1, 0, 1), id(0, 0, 1)], [id(0, 1, 0), id(0, 1, 1), id(1, 1, 1), id(1, 1, 0)],
        [id(0, 0, 0), id(0, 1, 0), id(1, 1, 0), id(1, 0, 0)], [id(0, 0, 1), id(1, 0, 1), id(1, 1, 1), id(0, 1, 1)],
    ];
    for f in &faces[..6 - drop] { d.push(4.0); d.extend(f) }
    d
}

#[test]
fn a_closed_mesh_is_a_solid_an_open_one_a_sheet() {
    let k = Occt;
    let s = k.polyhedron(&cube(10.0, 0)).unwrap();
    assert_eq!(k.solid_count(&s), 1);
    assert_eq!(k.face_count(&s), 6);
    assert!((k.tessellate(&s, 0.01).unwrap().volume() - 8000.0).abs() < 1e-6);
    let open = k.polyhedron(&cube(10.0, 1)).unwrap();
    assert!(k.is_sheet(&open));
    assert!(!k.is_sheet(&s));
    assert_eq!(k.face_count(&open), 5);
    // A bent quad is two flat triangles.
    let bent = [4.0, 0.0, 0.0, 0.0, 10.0, 0.0, 0.0, 10.0, 3.0, 10.0, 0.0, 0.0, 10.0, 4.0, 0.0, 1.0, 2.0, 3.0];
    assert_eq!(k.face_count(&k.polyhedron(&bent).unwrap()), 2);
    assert!(k.polyhedron(&[3.0, 0.0, 0.0, 0.0]).is_err());
}

#[test]
fn the_outbox_goes_in_as_one_step_and_replaces_what_it_sent_before() {
    let mut doc = Document::new(Occt);
    let made = doc.commit_incoming(&[
        Incoming { mesh: Some(cube(10.0, 0)), ..Default::default() },
        Incoming { mesh: Some(vec![1.0]), ..Default::default() },
    ]);
    let id = *made[0].as_ref().unwrap();
    assert!(made[1].is_err(), "a broken mesh fails alone");
    let again = doc.commit_incoming(&[Incoming { mesh: Some(cube(5.0, 0)), replace: Some(id), ..Default::default() }]);
    assert_eq!(*again[0].as_ref().unwrap(), id);
    let vol = |doc: &Document<Occt>| doc.kernel.tessellate(doc.get(id).unwrap(), 0.01).unwrap().volume();
    assert!((vol(&doc) - 1000.0).abs() < 1e-6);
    doc.undo();
    assert!((vol(&doc) - 8000.0).abs() < 1e-6);
    doc.undo();
    assert!(doc.get(id).is_none());
}
