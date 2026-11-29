// A small WebSocket server side (RFC 6455) for the app link: text frames only, one JSON message per
// frame. Node has a WebSocket client built in but no server, and the MCP server keeps no
// dependencies of its own, so the handshake and framing are here (about what the app link needs:
// masked client frames in, unmasked frames out, ping/pong and close).

import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** The accept key for a client's Sec-WebSocket-Key. */
export const acceptKey = key => createHash('sha1').update(key + GUID).digest('base64');

/** One frame: FIN set, `op` (1 text, 8 close, 9 ping, 10 pong), not masked (server to client). */
export function frame(op, payload = Buffer.alloc(0)) {
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    const n = data.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n])
        : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255])
        : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
    return Buffer.concat([head, data]);
}

/**
 * Parse whole frames off the front of `buf`. Returns { frames: [{ op, fin, data }], rest }.
 * Frames from a client are masked; unmasked ones are read as they are.
 */
export function parseFrames(buf) {
    const frames = [];
    let at = 0;
    while (buf.length - at >= 2) {
        const b0 = buf[at], b1 = buf[at + 1];
        let n = b1 & 127, p = at + 2;
        if (n === 126) { if (buf.length - p < 2) break; n = buf.readUInt16BE(p); p += 2; }
        else if (n === 127) { if (buf.length - p < 8) break; n = Number(buf.readBigUInt64BE(p)); p += 8; }
        const masked = (b1 & 128) !== 0;
        const mask = masked ? buf.subarray(p, p + 4) : null;
        if (masked) p += 4;
        if (buf.length - p < n) break;
        const data = Buffer.from(buf.subarray(p, p + n));
        if (mask) for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
        frames.push({ op: b0 & 15, fin: (b0 & 128) !== 0, data });
        at = p + n;
    }
    return { frames, rest: buf.subarray(at) };
}

/**
 * Take over an HTTP upgrade as a WebSocket. `onText(text)` gets each message; returns
 * { send(text), close(), on closed }.
 */
export function upgrade(req, socket, { onText, onClose = () => {} }) {
    const key = req.headers['sec-websocket-key'];
    if (!key || (req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return null;
    }
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${acceptKey(key)}`, '', ''].join('\r\n'));
    socket.setNoDelay(true);
    let buf = Buffer.alloc(0), parts = [], open = true;
    const conn = {
        send(text) { if (open) socket.write(frame(1, Buffer.from(text))); },
        close() { if (!open) return; open = false; try { socket.end(frame(8)); } catch { /* gone */ } onClose(); },
        get open() { return open; },
    };
    socket.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        const { frames, rest } = parseFrames(buf);
        buf = rest;
        for (const f of frames) {
            if (f.op === 8) return conn.close();
            if (f.op === 9) { socket.write(frame(10, f.data)); continue; }
            if (f.op === 10) continue;
            parts.push(f.data);
            if (f.fin) { const text = Buffer.concat(parts).toString('utf8'); parts = []; onText(text); }
        }
    });
    socket.on('close', () => { if (open) { open = false; onClose(); } });
    socket.on('error', () => conn.close());
    return conn;
}
