/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* Minimal ANSI SGR renderer: colours, bold, italic, underline. Other escape sequences are dropped. */

export interface AnsiStyle {
    color?: string;
    background?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
}

export interface AnsiSegment {
    text: string;
    style: AnsiStyle;
}

const BASIC = [
    '#000000',
    '#cd3131',
    '#0dbc79',
    '#e5e510',
    '#2472c8',
    '#bc3fbc',
    '#11a8cd',
    '#e5e5e5',
];
const BRIGHT = [
    '#666666',
    '#f14c4c',
    '#23d18b',
    '#f5f543',
    '#3b8eea',
    '#d670d6',
    '#29b8db',
    '#ffffff',
];

const color256 = (n: number): string | undefined => {
    if (n < 0 || n > 255) return undefined;
    if (n < 8) return BASIC[n];
    if (n < 16) return BRIGHT[n - 8];
    if (n >= 232) {
        const v = 8 + (n - 232) * 10;
        return `rgb(${v},${v},${v})`;
    }
    const i = n - 16;
    const level = (x: number) => (x === 0 ? 0 : 55 + x * 40);
    return `rgb(${level(Math.floor(i / 36))},${level(
        Math.floor(i / 6) % 6
    )},${level(i % 6)})`;
};

const applySgr = (style: AnsiStyle, params: number[]): AnsiStyle => {
    let s = { ...style };
    for (let i = 0; i < params.length; i += 1) {
        const p = params[i];
        if (p === 0) s = {};
        else if (p === 1) s.bold = true;
        else if (p === 3) s.italic = true;
        else if (p === 4) s.underline = true;
        else if (p === 22) s.bold = false;
        else if (p === 23) s.italic = false;
        else if (p === 24) s.underline = false;
        else if (p >= 30 && p <= 37) s.color = BASIC[p - 30];
        else if (p >= 90 && p <= 97) s.color = BRIGHT[p - 90];
        else if (p >= 40 && p <= 47) s.background = BASIC[p - 40];
        else if (p >= 100 && p <= 107) s.background = BRIGHT[p - 100];
        else if (p === 39) s.color = undefined;
        else if (p === 49) s.background = undefined;
        else if (p === 38 || p === 48) {
            let c: string | undefined;
            if (params[i + 1] === 5) {
                c = color256(params[i + 2]);
                i += 2;
            } else if (params[i + 1] === 2) {
                c = `rgb(${params[i + 2] ?? 0},${params[i + 3] ?? 0},${
                    params[i + 4] ?? 0
                })`;
                i += 4;
            }
            if (p === 38) s.color = c;
            else s.background = c;
        }
    }
    return s;
};

// eslint-disable-next-line no-control-regex
const CSI = /\x1b\[([0-9;:<=>?]*)([a-zA-Z@~])/g;

export const parseAnsi = (
    text: string,
    initial: AnsiStyle = {}
): AnsiSegment[] => {
    const out: AnsiSegment[] = [];
    let style = initial;
    let last = 0;
    const push = (end: number) => {
        if (end > last) out.push({ text: text.slice(last, end), style });
    };
    CSI.lastIndex = 0;
    let m = CSI.exec(text);
    while (m) {
        push(m.index);
        last = m.index + m[0].length;
        if (m[2] === 'm') {
            const params =
                m[1] === '' ? [0] : m[1].split(/[;:]/).map(n => Number(n) || 0);
            style = applySgr(style, params);
        }
        m = CSI.exec(text);
    }
    push(text.length);
    return out;
};

/* True when `data` ends in the middle of an escape sequence (more bytes are on their way). */
export const endsInsideEscape = (data: string) => {
    const i = data.lastIndexOf('\x1b');
    if (i < 0) return false;
    const tail = data.slice(i);
    return (
        tail === '\x1b' ||
        (tail.startsWith('\x1b[') &&
            !/^\x1b\[[0-9;:<=>?]*[a-zA-Z@~]/.test(tail))
    );
};

export const stripAnsi = (text: string) => text.replace(CSI, '');
