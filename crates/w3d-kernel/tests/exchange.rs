#![cfg(all(feature = "occt", feature = "rhino"))]

use glam::DVec3;
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

// A box written as .3dm and read again keeps its volume.
#[test]
fn a_box_goes_to_3dm_and_back() {
    let k = Occt;
    let body = k.box_from_corners(DVec3::ZERO, DVec3::new(40.0, 30.0, 20.0));
    let path = std::env::temp_dir().join(format!("w3d_exchange_{}.3dm", std::process::id()));
    k.write_3dm(&body, &path).expect("write .3dm");
    let back = k.read_3dm(&path);
    let _ = std::fs::remove_file(&path);
    let back = back.expect("read .3dm");
    let v = k.tessellate(&back, 0.001).unwrap().volume();
    assert!((v - 24000.0).abs() < 1.0, "volume {v}");
}

// The open .3dm writer takes flat-sided bodies only; a round body gives an error and no file.
#[test]
fn a_round_body_is_refused_by_the_3dm_writer() {
    let k = Occt;
    let body = k.extrude(&Profile::Circle { center: (0.0, 0.0), radius: 10.0 }, &Frame::new(DVec3::ZERO, DVec3::X, DVec3::Z), &Extent::to(30.0)).unwrap();
    let path = std::env::temp_dir().join(format!("w3d_exchange_cyl_{}.3dm", std::process::id()));
    assert!(k.write_3dm(&body, &path).is_err());
    assert!(!path.exists());
}

// A file that is not ACIS data gives a clear error, not a crash.
#[test]
fn bad_sat_data_is_an_error() {
    let k = Occt;
    let path = std::env::temp_dir().join(format!("w3d_exchange_{}.sat", std::process::id()));
    std::fs::write(&path, b"this is not a sat file").unwrap();
    let got = k.read_sat(&path);
    let _ = std::fs::remove_file(&path);
    assert!(got.is_err());
}
