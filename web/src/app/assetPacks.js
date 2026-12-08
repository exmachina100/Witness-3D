// Asset packs (Plasticity 2026.2): a collection of assets (bodies kept outside any document)
// written to one file to reuse in other documents or hand to someone else. Plasticity's packs are
// ".plasticity-pack" files; ours are ".w3dpack", a JSON file of our own design holding each asset's
// STEP text and a small picture of it. The app remembers the packs loaded lately (Recent asset packs).

export const PACK_EXT = '.w3dpack';
export const PACK_FORMAT = 'witness3d-asset-pack';

/**
 * A pack file's text: `assets` is [{ name, step, thumb? }]; `groups` names the group assets and
 * the assets that are their parts ({ NAME: [part names] }), `groupThumbs` their pictures.
 */
export function makePack(name, assets, tags = [], groups = {}, groupThumbs = {}) {
    if (!String(name ?? '').trim()) throw new Error('a pack needs a name');
    if (!assets?.length) throw new Error('there are no assets to put in the pack');
    for (const a of assets) if (!a?.name || typeof a.step !== 'string' || !a.step.length) throw new Error(`the asset ${a?.name ?? ''} has no shape`);
    const have = new Set(assets.map(a => a.name));
    const kept = Object.fromEntries(Object.entries(groups ?? {}).filter(([, parts]) => Array.isArray(parts) && parts.length && parts.every(p => have.has(p))));
    return JSON.stringify({
        format: PACK_FORMAT, version: 1, name: String(name).trim(), tags,
        assets: assets.map(a => ({ name: a.name, step: a.step, ...(a.thumb ? { thumb: a.thumb } : {}) })),
        ...(Object.keys(kept).length ? { groups: kept, groupThumbs: Object.fromEntries(Object.entries(groupThumbs ?? {}).filter(([g, t]) => kept[g] && t)) } : {}),
    });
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
    const have = new Set(assets.map(a => a.name)), groups = {};
    for (const [g, parts] of Object.entries(pack.groups && typeof pack.groups === 'object' ? pack.groups : {})) {
        if (Array.isArray(parts) && parts.length && parts.every(p => typeof p === 'string' && have.has(p))) groups[g] = parts;
    }
    const groupThumbs = Object.fromEntries(Object.entries(pack.groupThumbs && typeof pack.groupThumbs === 'object' ? pack.groupThumbs : {}).filter(([g, t]) => groups[g] && typeof t === 'string'));
    return { name: String(pack.name || 'ASSET PACK'), tags: Array.isArray(pack.tags) ? pack.tags : [], assets, groups, groupThumbs };
}

/** The recent packs with `pack` (a name and its asset names) first, the same name only once, at most `max`. */
export function rememberPack(recent, pack, max = 8) {
    const entry = { name: pack.name, assets: pack.assets.map(a => a.name ?? a) };
    return [entry, ...(recent ?? []).filter(p => p.name !== entry.name)].slice(0, max);
}
