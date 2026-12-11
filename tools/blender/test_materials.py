# Materials over the bridge, checked inside Blender's Python module without the app:
#   python3.13 tools/blender/test_materials.py      (needs `pip install bpy`)
# A "meshes" message carrying a material makes a Principled BSDF material with its values; a
# changed value updates it in place without new geometry; a material the user set stays.
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import witness3d_bridge as w3d

failures = 0


def check(ok, what):
    global failures
    print("PASS" if ok else "FAIL", what)
    failures += not ok


def body(i, material=None, revision=1):
    o = {"id": i, "name": "Body %d" % i, "revision": revision, "path": [], "hidden": False,
         "positions": [0, 0, 0, 10, 0, 0, 0, 10, 0], "indices": [0, 1, 2], "faceIds": [0]}
    if material:
        o["material"] = material
    return o


chrome = {"id": 1, "name": "CHROME", "color": [0.9, 0.9, 0.9], "metalness": 1.0, "roughness": 0.05,
          "ior": 1.5, "opacity": 1.0, "transmission": 0.0, "clearcoat": 0.0, "clearcoatRoughness": 0.0, "sheen": 0.0}
scene = bpy.context.scene

v = w3d.material_values(chrome)
check(v["Metallic"] == 1.0 and v["Roughness"] == 0.05 and v["Base Color"] == (0.9, 0.9, 0.9, 1.0), "material_values maps the physical values")

w3d.apply_meshes(scene, {"type": "meshes", "document": "T", "objects": [body(1, chrome), body(2, chrome), body(3)]}, 0.001)
objs = {o["w3d_id"]: o for o in bpy.data.objects if o.get("w3d_id") is not None}
m1 = objs[1].data.materials[0] if len(objs[1].data.materials) else None
check(m1 is not None and m1.name == "CHROME", "a body with a material gets one named after it")
check(len(objs[2].data.materials) == 1 and objs[2].data.materials[0] is m1, "bodies sharing a material share it in Blender")
check(len(objs[3].data.materials) == 0, "a body without a material gets none")
bsdf = next(n for n in m1.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
check(abs(bsdf.inputs["Metallic"].default_value - 1.0) < 1e-6 and abs(bsdf.inputs["Roughness"].default_value - 0.05) < 1e-6, "its Principled BSDF holds the values")

# Same revision, new roughness: the material changes, the mesh is not rebuilt.
mesh_before = objs[1].data.as_pointer()
rough = dict(chrome, roughness=0.4)
w3d.apply_meshes(scene, {"type": "meshes", "document": "T", "objects": [body(1, rough), body(2, rough), body(3)]}, 0.001)
check(abs(bsdf.inputs["Roughness"].default_value - 0.4) < 1e-6 and objs[1].data.as_pointer() == mesh_before, "a changed value updates the material in place")

# The user's own material on a body is never replaced.
mine = bpy.data.materials.new("Mine")
objs[3].data.materials.append(mine)
w3d.apply_meshes(scene, {"type": "meshes", "document": "T", "objects": [body(1, rough), body(2), body(3, chrome)]}, 0.001)
check(objs[3].data.materials[0] is mine, "a material set in Blender stays")
check(len(objs[2].data.materials) == 0, "a body whose material was removed loses ours")

print("%d failure(s)" % failures)
sys.exit(1 if failures else 0)
