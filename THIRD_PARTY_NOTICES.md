# Third-party notices

## img2threejs
https://github.com/img2threejs/img2threejs, commit fe2b55080d5413cfd7adfa46168e8afca69e493a.
Copyright 2026 hoainho. Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

This repository adapts, in JavaScript, values, formulas and layouts from these img2threejs files. No img2threejs file is copied or run.

| img2threejs file | Adapted in | What |
|---|---|---|
| docs/materials/material-reference.json | skills/pc-part-reconstruction/generators/shared/finishes.mjs | the metalness and roughness priors of metal.gold, metal.steel-brushed, metal.steel-polished, metal.aluminum, metal.copper, plastic.matte, plastic.glossy and rubber.matte |
| forge/stage1_intake/extract_pbr_evidence.py, forge/stage1_intake/material_region_analysis.py | skills/pc-part-reconstruction/scripts/photo.mjs `regionEvidence` | the per-region evidence: a k-means palette seeded in luma order, the dominant colour as albedo, the per-pixel roughness estimate from local contrast and highlights, the near-neutral observation |
| forge/stage3_build/bake_projected_texture.py | skills/pc-part-reconstruction/generators/shared/assemble.mjs `projectTop`, scripts/build.mjs | front projection of a registered photo onto the faces it sees, leaving unseen faces unprojected, and the projection's descriptor in the report |
| forge/stage4_review/material_views.py | skills/pc-part-reconstruction/scripts/review.mjs `closeupSheet`, scripts/render.mjs `framing` | the albedo-unlit, studio and grazing (elevation 8 degrees) views, framed with 0.12 padding |
| forge/stage4_review/make_comparison_sheet.py | skills/pc-part-reconstruction/scripts/review.mjs `panelRow` | the sheet layout: reference left and render right under dark title bars, gutter 24 px, title bar 28 px, its canvas, panel and divider colours |
| forge/stage4_review/append_review.py | skills/pc-part-reconstruction/scripts/review.mjs `partReview` | one recorded decision per review pass (continue or refine), and the pass names structural-pass and material-pass |

The tone mapping in render.mjs follows the Khronos PBR Neutral tone mapper as three.js's NeutralToneMapping implements it (MIT, Copyright 2010-2026 three.js authors), the environment BRDF Karis's published approximation, and the metal reflectances the measured values in Real-Time Rendering, 4th edition, table 9.2.
