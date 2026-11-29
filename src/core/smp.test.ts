/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import {
    buildSmp,
    cborDecode,
    cborEncode,
    crc16,
    Group,
    ImageId,
    Op,
    parseSmp,
    serialFrames,
    SmpDeframer,
} from './smp';

describe('crc16', () => {
    it('matches the CRC16-CCITT (XMODEM) check value', () => {
        expect(crc16(Buffer.from('123456789'))).toBe(0x31c3);
    });
});

describe('cbor', () => {
    it('encodes like the CBOR examples of RFC 8949', () => {
        expect(cborEncode(0).toString('hex')).toBe('00');
        expect(cborEncode(24).toString('hex')).toBe('1818');
        expect(cborEncode(1000).toString('hex')).toBe('1903e8');
        expect(cborEncode(-1).toString('hex')).toBe('20');
        expect(cborEncode('a').toString('hex')).toBe('6161');
        expect(cborEncode(new Uint8Array([1, 2])).toString('hex')).toBe(
            '420102'
        );
        expect(cborEncode({ a: 1 }).toString('hex')).toBe('a1616101');
        expect(cborEncode(true).toString('hex')).toBe('f5');
    });
    it('decodes what it encodes, including indefinite lengths', () => {
        const value = {
            images: [{ slot: 0, hash: new Uint8Array([1, 2, 3]), active: true }],
            rc: 0,
        };
        expect(cborDecode(cborEncode(value))).toEqual(value);
        // {_ "a": [_ 1, 2]}
        expect(
            cborDecode(Buffer.from('bf61619f0102ffff', 'hex'))
        ).toEqual({ a: [1, 2] });
    });
});

describe('smp over serial', () => {
    it('builds the 8 byte header', () => {
        const smp = buildSmp(Op.Write, Group.Image, ImageId.Upload, 7, {
            off: 0,
        });
        expect(smp.subarray(0, 8).toString('hex')).toBe(
            `0200${(smp.length - 8).toString(16).padStart(4, '0')}00010701`
        );
        expect(parseSmp(smp).body).toEqual({ off: 0 });
    });

    it('frames and deframes a packet that needs several lines', () => {
        const data = new Uint8Array(300).map((_, n) => n & 0xff);
        const smp = buildSmp(Op.Write, Group.Image, ImageId.Upload, 1, {
            off: 0,
            data,
        });
        const lines = serialFrames(smp);
        expect(lines.length).toBeGreaterThan(3);
        lines.forEach((l, n) => {
            expect(l.length).toBeLessThanOrEqual(127);
            expect(l.subarray(0, 2).toString('hex')).toBe(
                n === 0 ? '0609' : '0414'
            );
            expect(l[l.length - 1]).toBe(0x0a);
        });
        const deframer = new SmpDeframer();
        const wire = Buffer.concat([Buffer.from('some log\r\n'), ...lines]);
        // Delivered in odd pieces, like a serial port does.
        const got: Buffer[] = [];
        for (let i = 0; i < wire.length; i += 17)
            got.push(...deframer.feed(wire.subarray(i, i + 17)));
        expect(got).toHaveLength(1);
        expect(got[0].equals(smp)).toBe(true);
    });

    it('drops a packet with a wrong CRC', () => {
        const smp = buildSmp(Op.Read, Group.Image, ImageId.State, 1, null);
        const lines = serialFrames(smp);
        const bad = Buffer.from(lines[0]);
        bad[6] = bad[6] === 0x41 ? 0x42 : 0x41;
        expect(new SmpDeframer().feed(bad)).toHaveLength(0);
    });
});
