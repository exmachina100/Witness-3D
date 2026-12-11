# Online ambientCG library

The Materials tab has an ONLINE · AMBIENTCG section. It shows the materials of
[ambientCG](https://ambientcg.com) (CC0 1.0). You can put one on a body with one click.
The section is the same in the Classic layout and in the Focus layout.

## Use

1. Open the Materials tab. Click the globe button below the library.
2. Select a kind, or type words in the search box. The list shows 40 materials. The button below the list shows more.
3. Select one or more bodies. Click a material.
4. The app downloads the maps of the material. Then the selected bodies get the material.

A dot after the name shows that the file already has the material. A second click does not download it again.
With no body selected, the click only downloads the material. You then find it in Set Material, in SURFACE.

## What the app keeps

- The maps go into the file as an imported texture set (see `import-texture-set.md`). The file opens offline.
- The set keeps the ambientCG id as its credit. The SURFACE menu shows it.
- 526 materials have a measured size. The other materials use 1000 mm for each repeat. Change SCALE in Set Material if necessary.

## Network

- The app contacts ambientCG only after you open the section.
- Thumbnails and maps come from `f003.backblazeb2.com`, the picture host of ambientCG. The desktop app permits this host in its content security policy.
- Requests carry no referrer and no credentials.
- The maps are the 2048 px previews (colour, DirectX normal, roughness, metalness, ambient occlusion, opacity). The app scales them to 1024 px.

## Why the list is in the app

The ambientCG API and its .zip downloads send no CORS headers. A browser page cannot read them.
The picture host sends CORS headers. Thus the app has a list of the materials
(`web/src/app/materials/ambientcgIndex.js`) and reads only pictures online.

To refresh the list:

    node tools/materials/import-ambientcg.mjs

## Code

- `web/src/ambientcg.js`: search, kinds and addresses (pure, tested in `web/test/ambientcg.test.js`).
- `web/src/app/App.js`: the section (`drawOnline`, `takeOnline`).
- `tools/materials/import-ambientcg.mjs`: makes the list.
