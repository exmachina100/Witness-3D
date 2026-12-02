pub use inner::*;

#[cxx::bridge]
mod inner {
    unsafe extern "C++" {
        include!("opencascade-sys/include/b_rep_mesh.hxx");

        type TopoDS_Shape = crate::topo_ds::TopoDS_Shape;

        type BRepMesh_IncrementalMesh;
        #[cxx_name = "construct_unique"]
        fn IncrementalMesh_new(
            shape: &TopoDS_Shape,
            deflection: f64,
        ) -> UniquePtr<BRepMesh_IncrementalMesh>;
        /// With the angular deflection (radians) and whether the deflection is relative to each
        /// edge's size and the meshing runs in parallel.
        #[cxx_name = "construct_unique"]
        fn IncrementalMesh_new_with_angle(
            shape: &TopoDS_Shape,
            deflection: f64,
            relative: bool,
            angle: f64,
            parallel: bool,
        ) -> UniquePtr<BRepMesh_IncrementalMesh>;
        fn Shape(self: &BRepMesh_IncrementalMesh) -> &TopoDS_Shape;
        fn IsDone(self: &BRepMesh_IncrementalMesh) -> bool;
    }
}
