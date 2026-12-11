# Scanned materials (CC0)

The material library's textured presets use real PBR texture sets instead of the patterns we
generated in code (`web/src/app/materialTextures.js`, now listed as LEGACY PROCEDURAL in the
TEXTURE section's map menus). Reason (2026-12-09): the generated patterns read as computer graphics.
With the same renderer, scanned sets read as real wood, leather and metal.

## Sources and licence

All sets are CC0 1.0 (public domain). No attribution is required; we credit them anyway.

- Poly Haven (https://polyhaven.com/license): oak_veneer_01, walnut_veneer, plywood, brown_leather,
  fabric_leather_02, leather_white, scuba_suede, rough_linen, denim_fabric, concrete_floor_02,
  rusty_metal_02. Taken from the 1K JPG files.
- ambientCG (https://docs.ambientcg.com/license/): Metal009, Metal012, Metal051A, Metal038,
  Metal006, Metal050B, Metal029, DiamondPlate008A, Fabric004, Plastic018A, Plastic012A, Rubber001,
  Rubber004, Leather032, Leather037. Taken from the 1K-JPG packs. Most of these are made in
  Substance rather than photographed. They are physically based and tile cleanly.

Added 2026-12-11, all from ambientCG 1K-JPG packs: Marble001, Marble006, Granite002A, Terrazzo005,
Asphalt020S, Bricks059, Clay002, Clay003, Cardboard002, Paper001, Paper006, Styrofoam001, Cork003,
Chipboard004, and four see-through sets with an Opacity map: SheetMetal002 (perforated sheet),
Fence007A (wire mesh), Fence008A (fine mesh) and MetalWalkway013 (expanded metal). These replace the
generated perforated and woven-mesh patterns and the generated polished stone. No CC0 scan was
found for car-paint flake, knurl, rubber stipple or hex grille, so those four stay generated
(LEGACY PROCEDURAL). Forged carbon has no scan either: Terrazzo003 (dark stone chips, packed as a
tinted set `chips-dark`) under clearcoat stands in for its chopped-fibre flakes.

A see-through set's colour file is `<id>-color.png`, 48 colours, with the Opacity map as its alpha
(cut at 50%; thin wires are thickened a little so they survive being seen small). The viewport
shader discards below 0.5 alpha, three.js materials use `alphaTest`, and GLB export writes
`alphaMode: MASK`.

`web/src/app/scans/scans.json` lists each set's source id, mean roughness and metalness.

## Packing

`tools/scans/pack-scans.py <ambientCG dir> <Poly Haven dir> <out dir>` writes three files a set:

- `<id>-color.jpg`: 1024 px sRGB base colour. Tinted sets (plastics, rubber, suede, linen, white
  leather) are greyscale with a linear mean of 0.8, and the material colour sets their hue (shader
  gain 1.25). Dark metal scans are lifted to a linear mean of 0.55, a steel-like reflectance.
- `<id>-normal.jpg`: 1024 px tangent-space normal, OpenGL (green up).
- `<id>-arm.jpg`: 512 px, red AO, green roughness, blue metalness (glTF's packing). ambientCG sets
  without AO or metalness get white there, so the material's own values apply.

The 45 sets take about 22 MB in the repo, and both builds ship them, so they work offline.

## How they are drawn

- Viewport (App.js `shade(own)`): box (triplanar) mapping at the set's real size (`textureScale` mm).
  The normal map uses a whiteout blend per projection axis. The other projections use a tangent
  frame from screen derivatives. Roughness and metalness multiply the material's values (a scan
  preset sets roughness 1, as scanned). AO darkens indirect light.
- Path traced: `traceLook` hands the tracer a copy of the mesh with UVs from
  `texturePlacement.placeTriangle`, and the maps as map, normalMap and roughness/metalness/aoMap.
- GLB export and Studio snapshot: baseColor, normal, and ARM as both metallicRoughness and
  occlusion.
- Studio (`studio-lab/studio-material.js`) and the library swatches load the same files.

## Light calibration

The Studio lighting preset was about 3x too bright for diffuse surfaces. An 18% grey card measured
about 213/255 on its top face. Most of the light now comes from a soft room, and the panels are at
0.2 of their old strength. That grey card now reads 156 top, 127 and 105 on the sides, and chrome
still mirrors a bright surround.
