# Live editing

Plan: `/mnt/project-files/witness3d/live-edge-blend-strategy.md` and `live-editing-ideas.md` (user chose "foundation, then the top 4 ideas", 2026-12-08). Plasticity has no history; beyond its session-only bridge constraints, everything here goes past parity and is marked so.

## Foundation

### F1 Fast preview (both builds)
While face control points are moved (G, R, S on picked points), B-spline faces are drawn straight from their points in JS (`web/src/splineEval.js`, `web/src/fastSheets.js`): no kernel call per frame. The kernel's exact preview replaces it once the pointer rests 180 ms, and the commit is unchanged. A face is drawn this way only when it is non-rational and untrimmed (its spline's area matches its shown triangles within 1 %); other faces use the kernel as before. The face splines come from `edgeFaces`, which both builds answer, read once per shown body.

### F6 Live seam readout (both builds)
While a sheet's points move, a chip on the nearest seam to another sheet (within 5 % of the sheet's size) shows the level reached and the worst gap, angle and curvature difference across it (`web/src/seamReadout.js`), against Analysis's tolerances (G0 0.01 mm, G1 0.5°, G2 5 %): green G2, yellow G1, orange G0, red OPEN. Beyond parity (Plasticity shows Analysis only inside Edge Align).
