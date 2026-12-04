/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* Serial connection - replaces the pySerial reader thread of the Python app. */
import { StringDecoder } from 'string_decoder';
import type { AutoDetectTypes } from '@serialport/bindings-cpp';
import {
    createSerialPort,
    getSerialPortOptions,
    type SerialPort as SharedSerialPort,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import { type SerialPortOpenOptions, SerialPort } from 'serialport';

import { endsInsideEscape } from './ansi';
import { appendRx } from './terminalStore';

export type Parity = 'none' | 'even' | 'odd' | 'mark' | 'space';

/* Like the Serial Terminal app: an option that is not set ("Default") is left to the driver. */
export interface SerialSettings {
    port: string;
    baudRate: number;
    dataBits?: 5 | 6 | 7 | 8;
    stopBits?: 1 | 2;
    parity?: Parity;
    rtscts?: boolean;
    xon?: boolean;
    xoff?: boolean;
    xany?: boolean;
}

/* Reads settings saved by this or an older version (which had flow control and RTS/DTR fields). */
export const normalizeSettings = (
    saved: Record<string, unknown> | undefined,
    base: SerialSettings
): SerialSettings => {
    if (!saved) return base;
    const out: SerialSettings = {
        port: typeof saved.port === 'string' ? saved.port : base.port,
        baudRate:
            Number(saved.baudRate) > 0 ? Number(saved.baudRate) : base.baudRate,
    };
    if ([5, 6, 7, 8].includes(Number(saved.dataBits)))
        out.dataBits = Number(saved.dataBits) as 5 | 6 | 7 | 8;
    if ([1, 2].includes(Number(saved.stopBits)))
        out.stopBits = Number(saved.stopBits) as 1 | 2;
    const parity = String(saved.parity ?? '').toLowerCase();
    if (['none', 'even', 'odd', 'mark', 'space'].includes(parity))
        out.parity = parity as Parity;
    ['rtscts', 'xon', 'xoff', 'xany'].forEach(k => {
        if (typeof saved[k] === 'boolean')
            (out as unknown as Record<string, unknown>)[k] = saved[k];
    });
    if (saved.flowControl === 'RTS/CTS') out.rtscts = true;
    if (saved.flowControl === 'XON/XOFF') {
        out.xon = true;
        out.xoff = true;
    }
    return out;
};

export const BAUD_RATES = [
    9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1000000,
];

/* An incomplete line is shown after this long, like the Python app's 50 ms buffer timeout. */
const PARTIAL_FLUSH_MS = 50;

export const listPorts = async () => {
    const ports = await SerialPort.list();
    return ports.map(p => p.path).sort();
};

let handle: SharedSerialPort | undefined;
let closed = true;
let decoder = new StringDecoder('utf8');
let partial = '';
let skipLf = false;
let flushTimer: ReturnType<typeof setTimeout> | undefined;

const flushPartial = () => {
    flushTimer = undefined;
    if (partial) {
        appendRx(partial);
        partial = '';
    }
};

/* Splits what arrived into lines; the unfinished tail waits for more data or the flush timer. */
export const feedRx = (data: string) => {
    let text = data;
    if (skipLf && text.startsWith('\n')) text = text.slice(1);
    skipLf = false;
    const combined = partial + text;
    partial = '';
    if (flushTimer) clearTimeout(flushTimer);

    const lines = combined.split(/\r\n|\n|\r/);
    const tail = lines.pop() ?? '';
    // A chunk that ends in a lone CR may be followed by the LF of the same line break.
    if (combined.endsWith('\r')) skipLf = true;
    lines.forEach(l => appendRx(l));

    if (tail) {
        partial = tail;
        flushTimer = setTimeout(
            flushPartial,
            endsInsideEscape(tail) ? PARTIAL_FLUSH_MS * 4 : PARTIAL_FLUSH_MS
        );
    }
};

/*
 * Raw received text, for the ANSI terminal (character mode). `null` means the view was cleared.
 */
type RawListener = (text: string | null) => void;
const rawListeners = new Set<RawListener>();
let rawBuffer = '';
const RAW_LIMIT = 200_000;

export const onRaw = (listener: RawListener) => {
    rawListeners.add(listener);
    return () => {
        rawListeners.delete(listener);
    };
};
const scrollListeners = new Set<() => void>();
export const onScrollToBottom = (listener: () => void) => {
    scrollListeners.add(listener);
    return () => {
        scrollListeners.delete(listener);
    };
};
export const scrollToBottom = () => scrollListeners.forEach(l => l());
export const getRawBuffer = () => rawBuffer;
export const clearRaw = () => {
    rawBuffer = '';
    rawListeners.forEach(l => l(null));
};

/*
 * Timestamps: when on, every new line of the terminal output starts with the time it arrived. They are
 * written into the output itself, so the saved log and a terminal that is shown again have them too.
 */
let timestamps = false;
let atLineStart = true;
export const setTimestamps = (on: boolean) => {
    timestamps = on;
};

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const clock = () => {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(
        d.getSeconds()
    )}.${pad(d.getMilliseconds(), 3)}`;
};

/* Puts the time in front of each line that starts in `text`; empty lines stay empty. */
export const withTimestamps = (text: string, on: boolean, now = clock) => {
    const parts = text.split('\n');
    let out = '';
    parts.forEach((part, i) => {
        if (i > 0) {
            out += '\n';
            atLineStart = true;
        }
        if (part.length === 0) return;
        if (on && atLineStart && part.replace(/\r/g, '').length > 0)
            out += `\x1b[90m[${now()}]\x1b[39m `;
        if (part.replace(/\r/g, '').length > 0) atLineStart = false;
        out += part;
    });
    return out;
};

const publishRaw = (text: string) => {
    if (!text) return;
    const shown = withTimestamps(text, timestamps);
    rawBuffer = (rawBuffer + shown).slice(-RAW_LIMIT);
    rawListeners.forEach(l => l(shown));
};

export const isOpen = () => handle !== undefined && !closed;

export const toOpenOptions = (
    s: SerialSettings
): SerialPortOpenOptions<AutoDetectTypes> => ({
    path: s.port,
    baudRate: s.baudRate,
    ...(s.dataBits !== undefined && { dataBits: s.dataBits }),
    ...(s.stopBits !== undefined && { stopBits: s.stopBits }),
    ...(s.parity !== undefined && { parity: s.parity }),
    ...(s.rtscts !== undefined && { rtscts: s.rtscts }),
    ...(s.xon !== undefined && { xon: s.xon }),
    ...(s.xoff !== undefined && { xoff: s.xoff }),
    ...(s.xany !== undefined && { xany: s.xany }),
    autoOpen: false,
});

/* The port is already open elsewhere with other settings: the UI offers to overwrite them. */
export class ConflictingSettingsError extends Error {}

/*
 * The handlers of the port that was used before. A closed port keeps receiving the data of its path,
 * so its handlers must be removed, otherwise every reconnect would show the data once more.
 */
let detachHandlers: (() => void)[] = [];
const detach = () => {
    detachHandlers.forEach(off => off());
    detachHandlers = [];
};

/* Takes over a port that is open: used after `connect` and by ConflictingSettingsDialog. */
export const attach = async (
    port: SharedSerialPort,
    s: SerialSettings,
    onClosed: (reason?: string) => void
) => {
    detach();
    decoder = new StringDecoder('utf8');
    partial = '';
    skipLf = false;
    handle = port;
    closed = false;

    detachHandlers.push(
        port.onData(chunk => {
            if (handle !== port) return;
            const text = decoder.write(Buffer.from(chunk));
            publishRaw(text);
            feedRx(text);
        }),
        port.onClosed(() => {
            if (handle === port) {
                closed = true;
                handle = undefined;
                onClosed();
            }
        })
    );
};

/* Opens the port through nRF Connect's shared serial port handling, like the Serial Terminal app. */
export const connect = async (
    s: SerialSettings,
    onClosed: (reason?: string) => void,
    overwrite = false
) => {
    if (handle) await disconnect();
    try {
        const port = await createSerialPort(toOpenOptions(s), {
            overwrite,
            settingsLocked: false,
        });
        await attach(port, s, onClosed);
    } catch (e) {
        const { message } = e as Error;
        // Another nRF Connect app has the port open with other settings (and may have locked them).
        if (/FAILED_DIFFERENT_SETTINGS|locked/i.test(message))
            throw new ConflictingSettingsError(message);
        throw e;
    }
};

/*
 * The port is open in another nRF Connect app with other settings: join it with the settings it has
 * now. The settings it uses are returned; they replace the ones that were selected here.
 */
export const joinActive = async (
    s: SerialSettings,
    onClosed: (reason?: string) => void
): Promise<SerialSettings> => {
    const active = await getSerialPortOptions(s.port);
    if (!active) throw new Error('Could not read the settings of the open port');
    const port = await createSerialPort(active, {
        overwrite: false,
        settingsLocked: false,
    });
    const next: SerialSettings = {
        port: s.port,
        baudRate: active.baudRate,
        dataBits: active.dataBits as SerialSettings['dataBits'],
        stopBits: active.stopBits as SerialSettings['stopBits'],
        parity: active.parity as SerialSettings['parity'],
        rtscts: active.rtscts,
        xon: active.xon,
        xoff: active.xoff,
        xany: active.xany,
    };
    await attach(port, next, onClosed);
    return next;
};

export const disconnect = async () => {
    const port = handle;
    handle = undefined;
    closed = true;
    detach();
    if (flushTimer) clearTimeout(flushTimer);
    flushPartial();
    if (port) await port.close();
};

/* Writes bytes without showing anything in the terminal (used when streaming a file). */
export const writeRaw = async (data: Buffer) => {
    if (!handle || closed) throw new Error('Not connected to a serial port');
    await handle.write(data);
};

/*
 * What the terminal shows for data we send, like the Serial Terminal app: in Line mode the sent line
 * as a green "> text", in Shell mode without device echo the printable characters, otherwise nothing.
 */
export type TxEcho = 'line' | 'chars' | 'off';
let txEcho: TxEcho = 'line';
export const setTxEcho = (mode: TxEcho) => {
    txEcho = mode;
};

const echoOf = (data: Buffer | string, kind?: 'text' | 'hex') => {
    const text = typeof data === 'string' ? data : data.toString('utf8');
    if (txEcho === 'line' || kind) {
        if (text.length === 1 && text.charCodeAt(0) === 12) return '';
        // eslint-disable-next-line no-control-regex
        const binary =
            kind === 'hex' ||
            (typeof data !== 'string' && /[\x00-\x08\x0e-\x1f]/.test(text));
        const shown = binary
            ? `HEX: ${[...data]
                  .map(b => b.toString(16).padStart(2, '0'))
                  .join(' ')
                  .toUpperCase()}`
            : text.trim();
        return `\x1b[32;1m> ${shown}\x1b[32;0m\r\n`;
    }
    if (txEcho === 'chars')
        return [...text]
            .filter(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126)
            .join('');
    return '';
};

/*
 * `kind` is for commands sent by the app (Send button, sequence): the terminal then always shows
 * them as "> text", also in Shell mode, where keystrokes are only echoed by the device.
 */
export const write = async (data: Buffer | string, kind?: 'text' | 'hex') => {
    if (!handle || closed) throw new Error('Not connected to a serial port');
    await handle.write(data);
    publishRaw(echoOf(data, kind));
};
