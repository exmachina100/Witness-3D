# Import texture set

In Set Material, the TEXTURE section's SURFACE row has two buttons beside the menu:

- **Import texture set** takes a set's image files, a `.zip` of them, or a `.glb` with a textured
  material. The set appears under IMPORTED in the SURFACE menu and the material takes it.
- **Flip normal green** switches an imported set's normal map between DirectX and OpenGL. Use it
  when bumps look like dents.

Plasticity's Texture section takes one image. This is an addition, not a parity item. The single
image slots (COLOR, ROUGHNESS, BUMP) stay as they were.

## What is recognised

Maps are found by file name (`web/src/textureSets.js`, `classifyMap`):

| Source | Names |
|---|---|
| Material Maker exports | albedo, metallic, roughness, normal, ao, depth, emission, orm |
| ambientCG | _Color, _NormalGL, _NormalDX, _Roughness, _Metalness, _AmbientOcclusion, _Opacity, _Displacement |
| Poly Haven | _diff, _nor_gl, _nor_dx, _rough, _metal, _ao, _arm, _disp |
| Substance, Quixel, others | basecolor, diffuse, col, nrm, glossiness, occlusionRoughnessMetallic, opacity, alpha, mask, height |
| glTF (.glb) | baseColorTexture, normalTexture, metallicRoughnessTexture, occlusionTexture of the first textured material |

Height and emission maps are recognised but not used yet. A normal map named DirectX is flipped to
OpenGL on import. A plain "normal" is taken as OpenGL, which is what Material Maker's Godot and Unity
templates and Blender write. Its Unreal template writes DirectX: use the flip button.

## How it is stored

The maps are packed into the same three pictures a bundled scan has: colour 1024 px (PNG with alpha
when the set has an opacity map, else JPEG), normal 1024 px, and ARM 512 px (red AO, green roughness, blue
metalness). Missing maps get neutral values, so the material's own Roughness and Metalness apply.

An imported set is a record `{ id: 'set:<name>', name, size, color, normal, arm, holes }` with the
pictures as data URLs (`scans.js` `registerScan`). Sets that a material uses are saved in the .w3d
app state (`scanSets`), so the file opens on another machine. Texture scale starts at 300 mm.

Everything that draws a bundled scan draws an imported one: viewport, swatches, Path traced, GLB export and
Studio (the set travels with the material in `studioState`).

## Material Maker

Material Maker (MIT, materialmaker.org) exports PBR maps through its Godot, Unity and Unreal templates,
and 1.6 has a basic glTF export. Any of those can be imported here. The materials on its website
carry their uploader's licence (CC0, CC-BY or CC-BY-SA), so Witness 3D ships none of them.
