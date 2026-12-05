# End-to-end test of the add-on's Outbox (Plasticity's Outbox) against the real bridge, run with
# Blender as a Python module (pip install bpy):
#   python tools/blender/test_outbox.py target/release/examples/bridge_demo
# Objects put in the document's Outbox collection go up to Witness 3D on Refresh: a plain cube and
# one with a Subdivision modifier (sent as its cage), one in a collection inside the Outbox (a
# group). The script checks what is sent, that Witness 3D answers with the body each became, that
# the bodies come back without duplicating the Outbox's objects, and that sending again replaces
# the body rather than adding one. (The demo server has no UI, so it makes every object of flat
# faces; the app runs PolySplines on SubD cages, tested in web/test/outbox.test.js.)

import os
import subprocess
import sys
import time

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import witness3d_bridge as w3d

server_bin = sys.argv[1]
PORT = 8992
server = subprocess.Popen([server_bin, str(PORT)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
assert server.stdout.readline().startswith("listening")
failures = 0


def say(line):
    server.stdin.write(line + "\n")
    server.stdin.flush()
    return server.stdout.readline().strip()


def wait_for(cond, what, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        w3d.pump()
        if cond():
            return
        time.sleep(0.05)
    raise AssertionError("timed out waiting for " + what)


def check(ok, what):
    global failures
    print("PASS" if ok else "FAIL", what)
    failures += not ok


def cube(name, size, at, col):
    me = bpy.data.meshes.new(name)
    s = size / 2
    vs = [(x, y, z) for x in (-s, s) for y in (-s, s) for z in (-s, s)]
    fs = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me.from_pydata(vs, [], fs)
    me.update()
    obj = bpy.data.objects.new(name, me)
    obj.location = at
    col.objects.link(obj)
    return obj


def state_doc():
    return w3d.state["document"]


def refresh():
    """The panel's Refresh."""
    return w3d.W3D_OT_refresh.execute(type("Op", (), {"report": lambda *a: None})(), bpy.context)


bpy.ops.wm.read_factory_settings(use_empty=True)
w3d.register()
scene = bpy.context.scene
scene.w3d_port = PORT
scene.w3d_scale = 0.001
w3d.connect(scene)
refresh()

try:
    wait_for(lambda: state_doc() is not None, "the document")
    doc = state_doc()
    root = w3d.collection(scene)
    box = w3d.outbox(root, doc)
    check(box.name.startswith("Outbox") and box.get("w3d_outbox"), "the document has an Outbox collection")
    inbox = [o for o in bpy.data.objects if o.get("w3d_id") is not None]
    check(len(inbox) == 1, "the enclosure came in (%d objects)" % len(inbox))

    # A plain 20 mm cube (Blender metres at scale 0.001), a SubD cube in a sub-collection.
    plain = cube("Plain", 0.02, (0.1, 0, 0), box)
    parts = bpy.data.collections.new("Parts")
    box.children.link(parts)
    soft = cube("Soft", 0.02, (0.2, 0, 0), parts)
    mod = soft.modifiers.new("Subdivision", "SUBSURF")
    mod.levels = 2

    put = w3d.outbox_upload(scene, doc, scene.w3d_scale)
    items = {i["name"]: i for i in put["items"]}
    check(put["type"] == "put" and set(items) == {"Plain", "Soft"}, "both Outbox objects are sent")
    check(items["Plain"]["kind"] == "mesh" and items["Soft"]["kind"] == "subd", "the one with Subdivision goes as a SubD cage")
    check(len(items["Soft"]["sizes"]) == 6, "the cage is sent, not the subdivided mesh (%d faces)" % len(items["Soft"]["sizes"]))
    xs = items["Plain"]["positions"][0::3]
    check(abs(min(xs) - 90) < 1e-3 and abs(max(xs) - 110) < 1e-3, "positions are world space in millimetres (x %.3f..%.3f)" % (min(xs), max(xs)))
    check([g["name"] for g in put["groups"]] == ["Parts"] and items["Soft"]["group"] == put["groups"][0]["blender_collection_id"]
          and items["Plain"]["group"] == "", "the sub-collection is sent as a group holding Soft")
    check(items["Soft"]["merge_patches"] and not items["Soft"]["interpolate_boundary"], "Merge Patches on and Interpolate Boundary off by default")
    check(len(soft.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) > 6 and mod.show_viewport,
          "the Subdivision modifier is back on afterwards")

    # Refresh: the list comes in, then the Outbox goes up, and Witness 3D answers.
    check(refresh() == {"FINISHED"}, "Refresh")
    wait_for(lambda: plain.get("w3d_sent_id") and soft.get("w3d_sent_id"), "Witness 3D's answer")
    first = (plain["w3d_sent_id"], soft["w3d_sent_id"])
    check(first[0] != first[1], "each object became its own body (%s)" % (first,))
    check(not w3d.state["error"], "no errors reported (%s)" % w3d.state["error"])
    # Live meshes after the upload: the new bodies are not brought in again as copies.
    refresh()
    for _ in range(20):
        w3d.pump()
        time.sleep(0.05)
    inbox = [o for o in bpy.data.objects if o.get("w3d_id") is not None]
    check(len(inbox) == 1, "the Outbox's bodies don't come back as copies (%d brought in)" % len(inbox))

    # Sending again replaces the bodies in place: same ids.
    plain.scale = (2, 2, 2)
    refresh()
    for _ in range(40):
        w3d.pump()
        time.sleep(0.05)
    check((plain["w3d_sent_id"], soft["w3d_sent_id"]) == first, "sending again keeps the bodies' ids")
finally:
    w3d.disconnect()
    say("quit")
    server.wait(timeout=5)

print("ALL PASSED" if not failures else "%d FAILED" % failures)
sys.exit(1 if failures else 0)
