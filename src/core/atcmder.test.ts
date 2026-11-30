/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import { endsInsideEscape, parseAnsi, stripAnsi } from './ansi';
import {
    PAGE_SIZE,
    parseCommandList,
    serializeCommandList,
} from './commandList';
import { asciiToHex, formatHexInput, hexToAscii, hexTextToBytes } from './hex';

describe('hex', () => {
    it('converts ASCII to HEX and back', () => {
        expect(asciiToHex('AT\r')).toBe('41 54 0D');
        expect(hexToAscii('41 54')).toBe('AT');
    });
    it('leaves odd or invalid HEX unchanged when converting to ASCII', () => {
        expect(hexToAscii('414')).toBe('414');
        expect(hexToAscii('ZZ')).toBe('ZZ');
    });
    it('normalises HEX input', () => {
        expect(formatHexInput('0x12 0x23')).toBe('12 23');
        expect(formatHexInput('1223')).toBe('12 23');
        expect(formatHexInput('abc')).toBe('AB C');
    });
    it('turns HEX text into bytes', () => {
        expect(Array.from(hexTextToBytes('01 ff'))).toEqual([1, 255]);
        expect(Array.from(hexTextToBytes('F'))).toEqual([15]);
        expect(hexTextToBytes('zz').toString()).toBe('zz');
    });
});

describe('ansi', () => {
    it('splits coloured text into styled segments', () => {
        const segs = parseAnsi('a\x1b[31mb\x1b[0mc');
        expect(segs.map(s => s.text)).toEqual(['a', 'b', 'c']);
        expect(segs[1].style.color).toBeDefined();
        expect(segs[2].style).toEqual({});
    });
    it('drops non-colour sequences and detects unfinished ones', () => {
        expect(stripAnsi('x\x1b[2Ky')).toBe('xy');
        expect(endsInsideEscape('abc\x1b[3')).toBe(true);
        expect(endsInsideEscape('abc\x1b[31m')).toBe(false);
    });
});

describe('command list', () => {
    const yamlText = `- index: 0
  checked: true
  title:
    text: AT+CEREG=1
    disabled: false
  time: 5.0
  hexmode: false
- index: 12
  checked: false
  title:
    text: "01 02"
    disabled: false
  time: 0.5
  hexmode: true
`;
    it('loads the desktop ATCMDer format and pads to whole pages', () => {
        const items = parseCommandList(yamlText);
        expect(items).toHaveLength(2 * PAGE_SIZE);
        expect(items[0].title.text).toBe('AT+CEREG=1');
        expect(items[12].hexmode).toBe(true);
        expect(items[5].title.text).toBe('');
    });
    it('round-trips', () => {
        const items = parseCommandList(yamlText);
        expect(parseCommandList(serializeCommandList(items))).toEqual(items);
    });
    it('rejects invalid files', () => {
        expect(() => parseCommandList('foo: bar')).toThrow(/array/);
        expect(() => parseCommandList('- index: -1')).toThrow(/index/);
    });
});

describe('terminal timestamps', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { withTimestamps } = require('./serial');
    const now = () => '12:00:00.000';
    const stamp = '\x1b[90m[12:00:00.000]\x1b[39m ';

    it('puts the time in front of every line', () => {
        expect(withTimestamps('a\r\nb\r\n', true, now)).toBe(
            `${stamp}a\r\n${stamp}b\r\n`
        );
    });
    it('does not stamp an empty line or the same line twice', () => {
        expect(withTimestamps('\r\n', true, now)).toBe('\r\n');
        expect(withTimestamps('x', true, now)).toBe(`${stamp}x`);
        expect(withTimestamps('y\r\n', true, now)).toBe('y\r\n');
    });
    it('leaves the text alone when off', () => {
        expect(withTimestamps('a\r\nb', false, now)).toBe('a\r\nb');
    });
});
