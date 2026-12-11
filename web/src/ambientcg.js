// The ONLINE section of the Materials tab: ambientCG's materials (https://ambientcg.com, CC0 1.0),
// browsed from a list kept in the app (app/materials/ambientcgIndex.js) and fetched one at a time.
// Pure: what to show and which addresses to read; the app does the fetching.
//
// Why these addresses: ambientCG's API and its .zip downloads answer without CORS headers, so a
// browser page cannot read them. Its picture host does send them, and holds each material's maps
// as 2048 px squares at a fixed address, which is what the app reads.

/** The host the pictures come from (thumbnails and maps). */
export const AMBIENTCG_HOST = 'https://f003.backblazeb2.com';
const MEDIA = `${AMBIENTCG_HOST}/file/ambientCG-Web/media`;
/** A scan with no measured size is laid on at this many millimetres per repeat. */
export const DEFAULT_SIZE = 1000;
/** Map letter of the list -> the name ambientCG gives the file. */
const MAP_FILES = { c: 'Color', n: 'NormalDX', r: 'Roughness', m: 'Metalness', a: 'AmbientOcclusion', o: 'Opacity' };

const safe = id => /^[A-Za-z0-9]+$/.test(id);
/** The kind a material belongs to, from its id: Bricks059 -> BRICKS, WoodFloor012A -> WOOD FLOOR. */
export const kindOf = id => id.replace(/[0-9]+[A-Z]*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();

/** One row of the list as an object: { id, title, label (the title as ambientCG writes it), kind, size, maps, tags, measured }. */
export function entryOf(row) {
    const [id, title, mm, maps, tags] = row;
    return { id, title: String(title).toUpperCase(), label: String(title), kind: kindOf(id), size: mm > 0 ? mm : DEFAULT_SIZE, measured: mm > 0, maps, tags: tags ?? '' };
}
/** The kinds in a list, most materials first is not wanted here: by name. */
export const kindsOf = rows => [...new Set(rows.map(r => kindOf(r[0])))].sort();

/**
 * The rows that match: every word of `query` must be in the id, title or tags; `kind` narrows to
 * one kind. Returns { total, items } with `limit` entries from `offset`.
 */
export function searchOnline(rows, { query = '', kind = '', offset = 0, limit = 40 } = {}) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = rows.filter(r => (!kind || kindOf(r[0]) === kind) && words.every(w => `${r[0]} ${r[1]} ${r[4] ?? ''}`.toLowerCase().includes(w)));
    return { total: hits.length, items: hits.slice(offset, offset + limit).map(entryOf) };
}

/** A small picture of the material on a sphere (128 or 256 px). */
export function thumbUrl(id, px = 128) {
    if (!safe(id)) throw new Error('Not an ambientCG id');
    return `${MEDIA}/thumbnail/${px >= 256 ? 256 : 128}-JPG-242424/${id}.jpg`;
}
/** The material's maps: [{ name, url }], named so Import texture set recognises each. */
export function mapUrls(entry) {
    if (!safe(entry.id)) throw new Error('Not an ambientCG id');
    return [...entry.maps].filter(c => MAP_FILES[c]).map(c => ({ name: `${entry.id}_${MAP_FILES[c]}.jpg`, url: `${MEDIA}/surface-preview/${entry.id}/${entry.id}_SQ_${MAP_FILES[c]}.jpg` }));
}
/** The id an online material's set takes in a file, so picking it twice reuses the first download. */
export const onlineSetId = id => `set:acg-${id.toLowerCase()}`;
/** The material's own page, for its credit. */
export const pageUrl = id => `https://ambientcg.com/a/${encodeURIComponent(id)}`;
