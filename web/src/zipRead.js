// Reads a .zip: the files named in its central directory, stored or deflated (the two methods
// every texture pack uses). Deflate runs through the platform's DecompressionStream.

/** The entries of a zip as [{ name, method, size, packed, offset }], directories left out. */
export function zipEntries(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('Not a zip file');
    const count = dv.getUint16(end + 10, true);
    let o = dv.getUint32(end + 16, true);
    const dec = new TextDecoder(), out = [];
    for (let k = 0; k < count && o + 46 <= bytes.length; k++) {
        if (dv.getUint32(o, true) !== 0x02014b50) throw new Error('Damaged zip file');
        const method = dv.getUint16(o + 10, true), packed = dv.getUint32(o + 20, true), size = dv.getUint32(o + 24, true);
        const n = dv.getUint16(o + 28, true), x = dv.getUint16(o + 30, true), c = dv.getUint16(o + 32, true), offset = dv.getUint32(o + 42, true);
        const name = dec.decode(bytes.subarray(o + 46, o + 46 + n));
        if (!name.endsWith('/')) out.push({ name, method, size, packed, offset });
        o += 46 + n + x + c;
    }
    return out;
}

/** One entry's bytes. */
export async function zipFile(bytes, entry) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(entry.offset, true) !== 0x04034b50) throw new Error('Damaged zip file');
    const start = entry.offset + 30 + dv.getUint16(entry.offset + 26, true) + dv.getUint16(entry.offset + 28, true);
    const body = bytes.subarray(start, start + entry.packed);
    if (entry.method === 0) return body.slice();
    if (entry.method !== 8) throw new Error(`Zip method ${entry.method} is not supported`);
    const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
