/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* HEX <-> ASCII helpers - port of the HEX mode functions in `serial_terminal.py`. */

/* "Hello" -> "48 65 6C 6C 6F" (UTF-8 bytes, so non-ASCII text survives the round trip). */
export const asciiToHex = (text: string) =>
    Array.from(Buffer.from(text, 'utf8'))
        .map(b => b.toString(16).toUpperCase().padStart(2, '0'))
        .join(' ');

/* "48 65" -> "He". Odd length or invalid input is returned unchanged. */
export const hexToAscii = (hexText: string) => {
    const hex = hexText.replace(/\s/g, '');
    if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex))
        return hexText;
    return Buffer.from(hex, 'hex').toString('utf8');
};

/* Bytes to send for a HEX mode command. Invalid HEX falls back to the text's UTF-8 bytes. */
export const hexTextToBytes = (hexText: string): Buffer => {
    if (!hexText) return Buffer.alloc(0);
    let hex = hexText.replace(/\s/g, '');
    if (!/^[0-9a-f]*$/i.test(hex)) return Buffer.from(hexText, 'utf8');
    if (hex.length % 2 !== 0) hex = `0${hex}`;
    return Buffer.from(hex, 'hex');
};

/* Accepts "0x12 0x23", "12 23", "1223", ... and returns "12 23". */
export const formatHexInput = (text: string) => {
    const hex = Array.from(text.matchAll(/(?:0[xX])?([0-9A-Fa-f]+)/g))
        .map(m => m[1])
        .join('')
        .toUpperCase();
    return (hex.match(/.{1,2}/g) ?? []).join(' ');
};

/* Where the caret goes after `formatHexInput`, given how many hex digits were before it. */
export const caretAfterFormat = (
    hexDigitsBeforeCaret: number,
    totalDigits: number
) => {
    if (hexDigitsBeforeCaret <= 0) return 0;
    const pairs = Math.floor(hexDigitsBeforeCaret / 2);
    const rest = hexDigitsBeforeCaret % 2;
    let pos = pairs * 3 + rest;
    if (pairs > 0 && rest === 0 && hexDigitsBeforeCaret < totalDigits) pos -= 1;
    return pos;
};

export const isHexText = (text: string) =>
    /^[0-9A-Fa-f\s]*$/.test(text.trim()) &&
    text.replace(/\s/g, '').length % 2 === 0;
