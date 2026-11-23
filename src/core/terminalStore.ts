/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * Terminal output and the TX/RX log live outside Redux: they change on every received line and
 * would otherwise re-render the whole app. Components subscribe through `useSyncExternalStore`.
 */
import { useEffect, useState } from 'react';

import { type AnsiStyle, parseAnsi } from './ansi';

export const MAX_LINES = 5000;
export const MAX_LOG = 2000;

export interface TerminalLine {
    id: number;
    time: string;
    text: string;
    /* SGR state at the start of this line, so colours carry over line breaks. */
    startStyle: AnsiStyle;
    tx: boolean;
}

export interface LogEntry {
    id: number;
    direction: 'TX' | 'RX';
    text: string;
    time: string;
}

const timestamp = () => {
    const d = new Date();
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(
        d.getMilliseconds(),
        3
    )}`;
};

class Store<T> {
    private items: T[] = [];
    private listeners = new Set<() => void>();
    private pending = false;
    private snapshot: readonly T[] = [];

    subscribe = (l: () => void) => {
        this.listeners.add(l);
        return () => {
            this.listeners.delete(l);
        };
    };

    getSnapshot = () => this.snapshot;

    push(item: T, max: number) {
        this.items.push(item);
        if (this.items.length > max)
            this.items.splice(0, this.items.length - max);
        this.schedule();
    }

    clear() {
        this.items = [];
        this.schedule();
    }

    all() {
        return this.items;
    }

    /* Several lines arriving together produce one render. */
    private schedule() {
        if (this.pending) return;
        this.pending = true;
        const flush = () => {
            this.pending = false;
            this.snapshot = [...this.items];
            this.listeners.forEach(l => l());
        };
        if (typeof requestAnimationFrame === 'function')
            requestAnimationFrame(flush);
        else setTimeout(flush, 0);
    }
}

const lines = new Store<TerminalLine>();
const log = new Store<LogEntry>();
let nextId = 1;
let carryStyle: AnsiStyle = {};

/* `text` is one chunk as received (a line, or the tail of a partial line). */
export const appendRx = (text: string) => {
    const time = timestamp();
    const startStyle = carryStyle;
    const segs = parseAnsi(text, carryStyle);
    if (segs.length) carryStyle = segs[segs.length - 1].style;
    lines.push(
        {
            id: nextId,
            time,
            text: text.replace(/\r?\n$|\r$/, ''),
            startStyle,
            tx: false,
        },
        MAX_LINES
    );
    log.push(
        {
            id: nextId,
            direction: 'RX',
            text: text.replace(/[\r\n]+$/, ''),
            time,
        },
        MAX_LOG
    );
    nextId += 1;
};

export const appendTx = (text: string) => {
    const time = timestamp();
    lines.push({ id: nextId, time, text, startStyle: {}, tx: true }, MAX_LINES);
    log.push({ id: nextId, direction: 'TX', text, time }, MAX_LOG);
    nextId += 1;
};

export const appendInfo = (text: string) =>
    lines.push(
        {
            id: (nextId += 1),
            time: timestamp(),
            text: `\x1b[90m${text}\x1b[0m`,
            startStyle: {},
            tx: false,
        },
        MAX_LINES
    );

export const clearTerminal = () => {
    lines.clear();
    log.clear();
    carryStyle = {};
};

export const allLines = () => lines.all();

/* React 16/17 has no useSyncExternalStore: subscribe by hand. */
const useStore = <T>(store: Store<T>) => {
    const [snapshot, setSnapshot] = useState(store.getSnapshot());
    useEffect(() => {
        setSnapshot(store.getSnapshot());
        return store.subscribe(() => setSnapshot(store.getSnapshot()));
    }, [store]);
    return snapshot;
};

export const useTerminalLines = () => useStore(lines);
export const useLog = () => useStore(log);
