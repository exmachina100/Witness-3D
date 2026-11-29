//! Fillet's Y-blend Attempt: the same rounds where the kernel closes a corner itself.
#![cfg(feature = "occt")]

use glam::DVec3;
use w3d_kernel::blend::{blend, BlendParams, FilletShape, EQUAL};
use w3d_kernel::occt::Occt;
use w3d_kernel::*;

#[test]
fn y_blend_attempt_rounds_a_box_as_the_plain_fillet_does() {
    let k = Occt;
    let body = k.box_from_corners(DVec3::ZERO, DVec3::new(20.0, 20.0, 20.0));
    let p = |yblend| BlendParams { edges: (0..12).collect(), size: 4.0, kind: Blend::Fillet, angle: EQUAL, variable: vec![], shape: FilletShape::Round, tension: 0.5, limits: vec![], yblend };
    let plain = blend(&k, &body, &p(false)).unwrap().solid;
    let attempt = blend(&k, &body, &p(true)).unwrap().solid;
    assert!(k.is_valid(&attempt));
    assert_eq!(k.face_count(&attempt), k.face_count(&plain));
    assert!((k.tessellate(&attempt, 0.01).unwrap().volume() - k.tessellate(&plain, 0.01).unwrap().volume()).abs() < 1e-6);
}
