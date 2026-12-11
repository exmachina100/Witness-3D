# Real materials in the library (plan, 2026-11-29)

The user's ask (2026-11-29): library materials must be materials, not colour palettes. Right now:

- The 21 presets (`MATERIAL_LIBRARY` in `web/src/app/shading.js`) do carry physical values (metalness,
  roughness, clearcoat, sheen, transmission, IOR, density). But the M panel and the Materials tab
  show each one as a flat colour square, so chrome, brushed steel, glass and ABS look alike.
- None of them has a texture. Only a user's own image can be added (TEXTURE section, #481).
- Surface detail that makes a material read as itself is missing: brushed grain, wood grain,
  carbon weave, knurl, leather pores, bumps, normal and roughness maps.
- Shader (matcap) modes show the colour only. Physical properties show in Render mode.

Plasticity's materials (Basics 10:53-12:37): a physical material per body: Color, Roughness, Metalness,
IOR, Opacity, Reflection, Transmission, Advanced (Density), Texture (scale, blending, rotate). Its library
tiles are rendered spheres. We mirror that behaviour with our own presets and our own textures. Nothing
is taken from Plasticity's library files.

## Steps (one PR each)

1. **Rendered swatches.** Each library tile and each Used-materials row shows a lit sphere of the
   material, not a flat colour. It is drawn once per material by a small offscreen renderer (the same
   MeshPhysicalMaterial and studio environment as Render mode, 96 px), cached, and redrawn when the
   material changes. Done when chrome, brushed steel, glass, rubber and car paint are told apart at
   a glance.
2. **Texture maps in the material model.** Alongside `texture` (colour), add `roughnessMap`,
   `normalMap` (with strength), `bumpMap` and anisotropy (direction and strength, for brushed metal).
   Box mapping (the shader from #481) applies to every map with the same scale and rotate. The
   material editor's TEXTURE fold gets a slot per map. Saved in the .w3d file like `texture`.
   *Done (first part):* COLOR, ROUGHNESS (green channel scales roughness) and BUMP (red channel is a
   height, BUMP STRENGTH scales it) slots, each loadable and removable, all on the same box mapping;
   swatches show them too. Slots accept an image or `proc:<kind>` for step 3. Normal maps and
   anisotropy come with the brushed-metal texture in step 3, since nothing feeds them before then.
3. **Procedural texture set of our own.** Textures are generated at runtime (canvas and noise code in
   `web/src/app/materialTextures.js`), so there are no image files and no licences to track:
   - brushed metal: anisotropic streaks, roughness and normal;
   - wood grain: colour, roughness, bump;
   - carbon fibre twill: colour, normal;
   - knurl and diamond plate: normal;
   - leather: normal, roughness;
   - concrete and cast metal: colour noise, roughness;
   - rubber stipple: normal.

   Each takes a seed and a size, and each is tiled seamlessly.

   *Done:* `web/src/app/materialTextures.js` makes all nine as colour and data pictures (data: height
   in red for BUMP, roughness in green for ROUGHNESS). Every map slot in the TEXTURE section has a
   picker listing them beside its load and remove buttons; a slot holds `proc:<kind>[:seed]`, so files
   store a name, not pixels. Normal maps and anisotropy are still to come; bump covers the relief.
4. **A real library.** About 40 presets in categories, each with full physical values and its
   texture set:
   - Metals: polished, brushed, anodised, cast, chrome, gold, copper, titanium.
   - Plastics: gloss, matte, textured ABS, PLA, nylon, translucent PC.
   - Rubber and silicone.
   - Glass and acrylic: clear, frosted, smoked.
   - Paint: gloss, metallic flake, matte, car paint with clearcoat.
   - Wood: oak, walnut, plywood.
   - Fabric and leather.
   - Stone and concrete.

   The Materials tab gets an "All materials" category dropdown and search, as Plasticity's does.
   Densities stay, for Mass.

   *Done:* 43 presets in `MATERIAL_LIBRARY` with a `category` each (`MATERIAL_CATEGORIES`), the grained
   ones on our own textures (brushed aluminium/steel, cast iron, knurled steel, diamond plate,
   textured ABS, carbon fibre, stippled rubber, powder coat, oak, walnut, plywood, leathers,
   concrete, polished stone). The Materials tab has the category list (ALL MATERIALS first) and a
   search box above the tiles.
5. **Shader modes show the material.** In the colour matcap modes, a body with a material shows its
   colour and texture lit by the matcap, with metal tinting the highlight and roughness softening it.
   Render mode stays fully physical. The default grey matcap stays for bodies without a material.

   *Done:* in Ceramic dark (0) and Ceramic light (4) a body with a material is lit from its
   values: metal shows a tinted reflection of a soft studio (bright top, horizon band, grey floor)
   and tints its highlight, roughness widens and dims the highlight and flattens the reflection,
   dark materials keep a small neutral lift so their grain reads, and colour textures and bump
   show as in Render mode. The other colour modes keep their flat material colour.
6. **Materials leave with the model.** GLB and 3MF exports carry the physical values. GLB also carries
   the maps, baked through per-face box UVs made at export. The C4D and Blender bridges send the
   values so a render there starts close.

   *Done (exports):* GLB carries each material whole: colour, metal, roughness, opacity, and
   clearcoat, sheen, transmission (with volume thickness), IOR and iridescence as the
   KHR_materials extensions. Maps go in as PNGs on box-mapped UVs made per triangle at export:
   colour as baseColorTexture, roughness as metallicRoughnessTexture, and a generated bump baked to a
   normalTexture (a user's bump image is left out, as it would need decoding). 3MF names metal and
   roughness in the Materials extension's pbmetallic display properties and writes opacity as the
   colour's alpha. The bridges send each body's material values too (2026-12-11): colour (linear), metalness,
   roughness, IOR, opacity, transmission, clearcoat and sheen. Blender gets a Principled BSDF
   material per Witness material, shared by the bodies using it and updated in place; Cinema 4D
   gets a standard material through a texture tag (colour and transparency; untested inside
   Cinema 4D). A material or texture tag the user set there is never replaced. Textures, scans and
   wear are not sent. Plasticity's bridge is not documented as sending materials, so this is ours.

## How we check it

- A web test per step: preset values are in range, every map is generated at the asked size and tiles
  seamlessly (left and right columns match), and saving and loading round-trips the material with its
  maps.
- Playwright screenshots of the Materials tab and of a scene with one body per category in Render mode,
  in shots/.
- Performance: swatch thumbnails render in under 5 ms each after the first, and procedural maps are
  made once per material and shared.

## Order and size

Steps 1 to 4 in order make the visible difference (step 2 is the plumbing the textures need), then 5
and 6. One PR per step, starting now alongside the 2026 video-parity round.

## Follow-up (2026-11-29): automotive, product design, glass and meshes

Asked by the user after step 6. The library grows to 77 presets in ten categories, with AUTOMOTIVE first
and MESH last:
- AUTOMOTIVE: metallic, pearl and candy paints, solid paint, matte wrap, satin and black chrome, tyre
  rubber, headlight, tinted and tail-light glass, interior plastic, Alcantara-like suede, nappa leather
  and forged carbon.
- Product design: soft-touch plastics, piano black, polypropylene, anodised silver/red/gold/space grey,
  bead-blasted steel, frosted and tinted acrylic, sapphire, translucent silicone.
- MESH: hex grille, perforated aluminium, speaker mesh, stainless wire mesh. Their colour pictures have
  holes (alpha 0, `PROC_HOLES`) that the viewport cuts out and GLB writes as alphaMode MASK.

New textures of our own: flake, suede, grain, hex-mesh, perforated, woven. Swatches now repeat a
texture by its Texture scale, so fine grains read fine.

