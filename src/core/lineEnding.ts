/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
export const LINE_ENDINGS = {
    NONE: '',
    LF: '\n',
    CR: '\r',
    CRLF: '\r\n',
} as const;
export type LineEndingName = keyof typeof LINE_ENDINGS;
