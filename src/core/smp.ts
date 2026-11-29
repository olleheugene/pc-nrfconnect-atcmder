/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * SMP (the protocol of MCUmgr) over a serial line, as spoken by the MCUboot serial recovery mode:
 * a CBOR body behind an 8 byte header, framed with length and CRC16 and sent as base64 lines.
 */

/* ---------- CBOR (the subset SMP needs) ---------- */

export type Cbor =
    | number
    | boolean
    | null
    | undefined
    | string
    | Uint8Array
    | Cbor[]
    | { [key: string]: Cbor };

const head = (major: number, n: number): number[] => {
    const m = major << 5;
    if (n < 24) return [m | n];
    if (n < 0x100) return [m | 24, n];
    if (n < 0x10000) return [m | 25, n >> 8, n & 0xff];
    return [
        m | 26,
        (n >>> 24) & 0xff,
        (n >>> 16) & 0xff,
        (n >>> 8) & 0xff,
        n & 0xff,
    ];
};

export const cborEncode = (value: Cbor): Buffer => {
    const out: Buffer[] = [];
    const put = (v: Cbor) => {
        if (v === null || v === undefined) out.push(Buffer.from([0xf6]));
        else if (typeof v === 'boolean')
            out.push(Buffer.from([v ? 0xf5 : 0xf4]));
        else if (typeof v === 'number') {
            if (!Number.isInteger(v)) throw new Error('Only integers');
            out.push(
                Buffer.from(v >= 0 ? head(0, v) : head(1, -1 - v))
            );
        } else if (typeof v === 'string') {
            const bytes = Buffer.from(v, 'utf8');
            out.push(Buffer.from(head(3, bytes.length)), bytes);
        } else if (v instanceof Uint8Array) {
            out.push(Buffer.from(head(2, v.length)), Buffer.from(v));
        } else if (Array.isArray(v)) {
            out.push(Buffer.from(head(4, v.length)));
            v.forEach(put);
        } else {
            const keys = Object.keys(v);
            out.push(Buffer.from(head(5, keys.length)));
            keys.forEach(k => {
                put(k);
                put(v[k]);
            });
        }
    };
    put(value);
    return Buffer.concat(out);
};

export const cborDecode = (data: Uint8Array): Cbor => {
    const buf = Buffer.from(data);
    let pos = 0;
    const BREAK = Symbol('break');

    const uint = (info: number): number => {
        if (info < 24) return info;
        if (info === 24) {
            pos += 1;
            return buf.readUInt8(pos - 1);
        }
        if (info === 25) {
            pos += 2;
            return buf.readUInt16BE(pos - 2);
        }
        if (info === 26) {
            pos += 4;
            return buf.readUInt32BE(pos - 4);
        }
        if (info === 27) {
            pos += 8;
            return Number(buf.readBigUInt64BE(pos - 8));
        }
        throw new Error('Unsupported CBOR length');
    };

    const read = (): Cbor | typeof BREAK => {
        const initial = buf.readUInt8(pos);
        pos += 1;
        const major = initial >> 5;
        const info = initial & 0x1f;
        if (major === 7) {
            if (info === 20) return false;
            if (info === 21) return true;
            if (info === 22 || info === 23) return null;
            if (info === 31) return BREAK;
            if (info === 26) {
                pos += 4;
                return buf.readFloatBE(pos - 4);
            }
            if (info === 27) {
                pos += 8;
                return buf.readDoubleBE(pos - 8);
            }
            throw new Error('Unsupported CBOR simple value');
        }
        if (major === 0) return uint(info);
        if (major === 1) return -1 - uint(info);
        if (major === 2 || major === 3) {
            const chunks: Buffer[] = [];
            if (info === 31) {
                for (;;) {
                    const part = read();
                    if (part === BREAK) break;
                    chunks.push(Buffer.from(part as Uint8Array | string));
                }
            } else {
                const n = uint(info);
                chunks.push(buf.subarray(pos, pos + n));
                pos += n;
            }
            const joined = Buffer.concat(chunks);
            return major === 2
                ? new Uint8Array(joined)
                : joined.toString('utf8');
        }
        if (major === 4) {
            const items: Cbor[] = [];
            if (info === 31) {
                for (;;) {
                    const item = read();
                    if (item === BREAK) break;
                    items.push(item);
                }
            } else {
                const n = uint(info);
                for (let k = 0; k < n; k += 1) items.push(read() as Cbor);
            }
            return items;
        }
        if (major === 5) {
            const map: { [key: string]: Cbor } = {};
            const entry = () => {
                const key = read();
                if (key === BREAK) return false;
                map[String(key)] = read() as Cbor;
                return true;
            };
            if (info === 31) {
                while (entry());
            } else {
                const n = uint(info);
                for (let k = 0; k < n; k += 1) entry();
            }
            return map;
        }
        // Tags: skip the tag, return what it wraps.
        uint(info);
        return read();
    };

    const value = read();
    return value === BREAK ? null : value;
};

/* ---------- CRC and framing ---------- */

/* CRC16-CCITT (polynomial 0x1021, initial value 0), as used by the serial transport. */
export const crc16 = (data: Uint8Array): number => {
    let crc = 0;
    data.forEach(byte => {
        crc ^= byte << 8;
        for (let i = 0; i < 8; i += 1)
            crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    });
    return crc;
};

export const Op = { Read: 0, ReadRsp: 1, Write: 2, WriteRsp: 3 } as const;
export const Group = { Os: 0, Image: 1 } as const;
export const OsId = { Echo: 0, Reset: 5 } as const;
export const ImageId = { State: 0, Upload: 1 } as const;

export interface SmpHeader {
    op: number;
    flags: number;
    length: number;
    group: number;
    seq: number;
    id: number;
}

export const buildSmp = (
    op: number,
    group: number,
    id: number,
    seq: number,
    body: Cbor
): Buffer => {
    const payload = cborEncode(body);
    const header = Buffer.alloc(8);
    header.writeUInt8(op, 0);
    header.writeUInt16BE(payload.length, 2);
    header.writeUInt16BE(group, 4);
    header.writeUInt8(seq & 0xff, 6);
    header.writeUInt8(id, 7);
    return Buffer.concat([header, payload]);
};

export const parseSmp = (packet: Uint8Array) => {
    const buf = Buffer.from(packet);
    if (buf.length < 8) throw new Error('SMP packet too short');
    const header: SmpHeader = {
        op: buf.readUInt8(0),
        flags: buf.readUInt8(1),
        length: buf.readUInt16BE(2),
        group: buf.readUInt16BE(4),
        seq: buf.readUInt8(6),
        id: buf.readUInt8(7),
    };
    const body =
        header.length > 0
            ? cborDecode(buf.subarray(8, 8 + header.length))
            : null;
    return { header, body };
};

/* Bytes of an SMP packet per line: 93 bytes become 124 base64 characters, so that a line, with its
 * 2 byte marker and the line feed, stays within 127 bytes. */
const RAW_PER_LINE = 93;
const START = Buffer.from([0x06, 0x09]);
const CONTINUE = Buffer.from([0x04, 0x14]);

/* The lines to write to the serial port for one SMP packet. */
export const serialFrames = (smp: Uint8Array): Buffer[] => {
    const tail = Buffer.alloc(2);
    tail.writeUInt16BE(crc16(smp), 0);
    const lead = Buffer.alloc(2);
    lead.writeUInt16BE(smp.length + 2, 0);
    const packet = Buffer.concat([lead, Buffer.from(smp), tail]);
    const lines: Buffer[] = [];
    for (let off = 0; off < packet.length; off += RAW_PER_LINE) {
        lines.push(
            Buffer.concat([
                off === 0 ? START : CONTINUE,
                Buffer.from(
                    packet.subarray(off, off + RAW_PER_LINE).toString('base64')
                ),
                Buffer.from('\n'),
            ])
        );
    }
    return lines;
};

const MAX_PENDING = 8192;

/* Collects the lines a device sends back and returns the SMP packets (without length and CRC). */
export class SmpDeframer {
    private pending = Buffer.alloc(0);

    private acc: Buffer | undefined;

    private expect: number | undefined;

    feed(chunk: Uint8Array): Buffer[] {
        const out: Buffer[] = [];
        let buf = Buffer.concat([this.pending, Buffer.from(chunk)]);
        for (let nl = buf.indexOf(0x0a); nl >= 0; nl = buf.indexOf(0x0a)) {
            this.line(buf.subarray(0, nl), out);
            buf = buf.subarray(nl + 1);
        }
        this.pending = buf.length > MAX_PENDING ? Buffer.alloc(0) : buf;
        return out;
    }

    private line(raw: Buffer, out: Buffer[]) {
        const start = raw.indexOf(START);
        const cont = raw.indexOf(CONTINUE);
        let at: number;
        let isStart: boolean;
        if (start >= 0 && (cont < 0 || start < cont)) {
            at = start;
            isStart = true;
        } else if (cont >= 0) {
            at = cont;
            isStart = false;
        } else return; // log output of the device, not a frame

        const data = Buffer.from(
            raw.subarray(at + 2).toString('ascii').trim(),
            'base64'
        );
        if (isStart) {
            this.acc = data;
            this.expect = undefined;
        } else if (this.acc) this.acc = Buffer.concat([this.acc, data]);
        else return;

        if (this.expect === undefined && this.acc.length >= 2)
            this.expect = this.acc.readUInt16BE(0);
        if (this.expect !== undefined && this.acc.length >= this.expect + 2) {
            const body = this.acc.subarray(2, 2 + this.expect);
            this.acc = undefined;
            this.expect = undefined;
            if (body.length < 2) return;
            const smp = body.subarray(0, body.length - 2);
            if (crc16(smp) === body.readUInt16BE(body.length - 2))
                out.push(Buffer.from(smp));
        }
    }
}
