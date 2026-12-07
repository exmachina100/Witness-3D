// Asset packs (Plasticity 2026.2): a collection of assets (bodies kept outside any document)
// written to one file to reuse in other documents or hand to someone else. Plasticity's packs are
// ".plasticity-pack" files; ours are ".w3dpack", a JSON file of our own design holding each asset's
// STEP text and a small picture of it. The app remembers the packs loaded lately (Recent asset packs).

export const PACK_EXT = '.w3dpack';
export const PACK_FORMAT = 'witness3d-asset-pack';

/** A pack file's text: `assets` is [{ name, step, thumb? }]. */
export function makePack(name, assets, tags = []) {
    if (!String(name ?? '').trim()) throw new Error('a pack needs a name');
    if (!assets?.length) throw new Error('there are no assets to put in the pack');
    for (const a of assets) if (!a?.name || typeof a.step !== 'string' || !a.step.length) throw new Error(`the asset ${a?.name ?? ''} has no shape`);
    return JSON.stringify({ format: PACK_FORMAT, version: 1, name: String(name).trim(), tags, assets: assets.map(a => ({ name: a.name, step: a.step, ...(a.thumb ? { thumb: a.thumb } : {}) })) });
}

/** The pack in a file's text, or an error saying why it isn't one. */
export function readPack(text) {
    let pack;
    try { pack = JSON.parse(text); } catch { throw new Error('that file is not an asset pack'); }
    if (pack?.format !== PACK_FORMAT) throw new Error('that file is not an asset pack');
    if (!(pack.version >= 1)) throw new Error('that asset pack has no version');
    if (pack.version > 1) throw new Error('that asset pack was made by a newer Witness 3D');
    const assets = (pack.assets ?? []).filter(a => a?.name && typeof a.step === 'string' && a.step.length);
    if (!assets.length) throw new Error('that asset pack holds no assets');
    return { name: String(pack.name || 'ASSET PACK'), tags: Array.isArray(pack.tags) ? pack.tags : [], assets };
}

/** The recent packs with `pack` (a name and its asset names) first, the same name only once, at most `max`. */
export function rememberPack(recent, pack, max = 8) {
    const entry = { name: pack.name, assets: pack.assets.map(a => a.name ?? a) };
    return [entry, ...(recent ?? []).filter(p => p.name !== entry.name)].slice(0, max);
}
