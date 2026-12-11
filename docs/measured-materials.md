# Measured material values (CC0)

Many presets in the material library (`MATERIAL_LIBRARY` in `web/src/app/shading.js`) take their
values from real measurements in the Physically Based database (https://physicallybased.info,
data CC0 1.0). Before that, every value was our own estimate, and the metals were too dark: our
aluminium was #c9ccd0 where the measured value is #f5f6f6, and our gold was #e6b84a where the measured value is #ffe496.

## The data

`web/src/app/materials/measured.js` is a trimmed copy of the database's API v2 `materials.json`.
It keeps the name, category, linear sRGB colour, metalness, roughness, IOR, density (kg/m³),
transmission, thin film, F82 edge tint and the reference URLs. Liquids, food and the human category are
left out. Refresh it with:

    node tools/materials/import-physicallybased.mjs            # from the database's GitHub copy
    node tools/materials/import-physicallybased.mjs file.json  # from a local copy

The database's shader-ball renders are CC BY 4.0, so we don't take them. Our swatches are our own.

## How a preset uses it

`measured('<database name>', keys)` in shading.js copies the named keys and records the entry
in the preset's `measured` field. The library tooltips show it.

- `FULL`: colour, metalness, IOR (dielectrics only) and density. Used for plain metals (aluminium,
  chrome, gold, copper, brass, titanium, silver, nickel, zinc, iron, platinum, tungsten, magnesium,
  stainless steel), clear plastics and glass, stone, paper, and the grey card.
- `PHYS`: IOR and density only, for presets whose colour is a choice (dyed plastic, tinted glass).
- `DENS`: density only, for scanned surfaces whose colour comes from the scan.
- `ANOD`: the anodised aluminium colours, with their measured roughness of 0.3.

Roughness is usually set by the preset after the spread. The database measures polished samples
(roughness 0 for most metals), and a library preset names a finish: polished, satin, brushed.
Rough materials whose roughness the database gives (tyre, brick, terracotta, paper, grey card) keep the
measured value.

Colour conversion: linear sRGB to sRGB with the standard transfer, rounded to 8 bits. Density: one
value as is, `[low, high, typical]` takes the typical, and `[low, high]` the middle, in g/cm³.

## Not used yet

- F82 edge tint (38 metals) is kept in the data. three.js's MeshPhysicalMaterial has no conductor
  edge-tint term, so it waits for Path traced or an OpenPBR / MaterialX export.
- Thin film (anodised titanium) needs iridescence IOR and a thickness range in our material model.
- Light sources and camera sensors (also CC0 in the database) could become Studio presets.

## Swatch exposure

With measured colours, the library swatches were too bright: the grey card read 182/255 at the
sphere's centre. Their exposure is now 0.7, which gives about 158, in line with Studio's grey-card
calibration in docs/scanned-materials.md. Shots: /mnt/project-files/witness3d/shots/measured/.
