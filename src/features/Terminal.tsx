/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * Terminal modelled on the Serial Terminal app (pc-nrfconnect-serial-terminal): output is emulated
 * by xterm.js; Line mode has an input line below it (history with Up / Down, Ctrl+U clears), Shell
 * mode sends every key to the device as typed.
 */
import React, { useEffect, useRef, useState } from 'react';
import { clipboard } from 'electron';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import {
    type IDisposable,
    type IMarker,
    Terminal as XTerm,
} from '@xterm/xterm';

import { HIGHLIGHT_COLORS } from '../core/highlightColors';
import {
    clearRaw,
    getRawBuffer,
    onRaw,
    onScrollToBottom,
    write,
} from '../core/serial';
import { appendTx } from '../core/terminalStore';
import { actions, sendText } from './atcmderSlice';
import { useAtcmder, useAtcmderDispatch } from './hooks';

import '../../node_modules/@xterm/xterm/css/xterm.css';

const FOREGROUND = '#eceff1';
const BACKGROUND = '#263238';
const SEARCH_DECORATIONS = {
    matchBackground: '#3f6f8f',
    matchOverviewRuler: '#3f6f8f',
    activeMatchBackground: '#00a9ce',
    activeMatchColorOverviewRuler: '#00a9ce',
};

const clearTerminal = (term?: XTerm) => {
    term?.write('\x1b[2K\r');
    term?.clear();
};

export default () => {
    const dispatch = useAtcmderDispatch();
    const { options, history, highlights } = useAtcmder();
    const lineMode = !options.charMode;

    const host = useRef<HTMLDivElement>(null);
    const term = useRef<XTerm>();
    const fit = useRef<FitAddon>();
    const search = useRef<SearchAddon>();
    const searchInput = useRef<HTMLInputElement>(null);
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<{ index: number; count: number }>();
    const input = useRef<HTMLInputElement>(null);
    const [cmdLine, setCmdLine] = useState('');
    // Counts back from the newest history entry; -1 is the line being typed.
    const [historyPos, setHistoryPos] = useState(-1);
    const autoScrollRef = useRef(options.autoScroll);
    autoScrollRef.current = options.autoScroll;
    const lineModeRef = useRef(lineMode);
    lineModeRef.current = lineMode;
    // Every slot has its own colour; a line that matches several slots gets the first one's.
    const patterns = useRef<{ text: string; color: string }[]>([]);
    patterns.current = highlights.flatMap((h, i) =>
        h.enabled && h.text.trim()
            ? [
                  {
                      text: h.text.trim().toLowerCase(),
                      color: HIGHLIGHT_COLORS[i % HIGHLIGHT_COLORS.length],
                  },
              ]
            : []
    );
    const rescan = useRef<(all: boolean) => void>();
    const patternKey = patterns.current
        .map(p => `${p.color}${p.text}`)
        .join('\n');

    useEffect(() => {
        if (!host.current) return undefined;
        const t = new XTerm({
            convertEol: false,
            cursorBlink: true,
            scrollback: 5000,
            fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
            fontSize: 13,
            theme: { foreground: FOREGROUND, background: BACKGROUND },
            disableStdin: lineModeRef.current,
            allowProposedApi: true,
        });
        const f = new FitAddon();
        t.loadAddon(f);
        const sa = new SearchAddon();
        t.loadAddon(sa);
        search.current = sa;
        const results = sa.onDidChangeResults(r =>
            setFound(
                r.resultCount > 0
                    ? { index: r.resultIndex, count: r.resultCount }
                    : undefined
            )
        );
        t.open(host.current);
        f.fit();

        // Highlights the lines that contain one of the texts of the HIGHLIGHT tab. Only lines that are
        // complete are looked at; a marker remembers how far the buffer has been scanned.
        let scanned: IMarker | undefined = t.registerMarker(0);
        let decorations: IDisposable[] = [];
        const scan = (all: boolean) => {
            const buf = t.buffer.active;
            const cursor = buf.baseY + buf.cursorY;
            if (all) {
                decorations.forEach(d => d.dispose());
                decorations = [];
            }
            const from = all || !scanned || scanned.line < 0 ? 0 : scanned.line;
            for (let y = from; y < cursor; y += 1) {
                const text = buf.getLine(y)?.translateToString(true);
                const hit =
                    text &&
                    patterns.current.find(p =>
                        text.toLowerCase().includes(p.text)
                    );
                if (hit) {
                    const marker = t.registerMarker(y - cursor);
                    const deco =
                        marker &&
                        t.registerDecoration({
                            marker,
                            width: t.cols,
                            backgroundColor: hit.color,
                        });
                    if (deco) decorations.push(deco);
                }
            }
            scanned?.dispose();
            scanned = t.registerMarker(0);
        };
        rescan.current = scan;
        const out = (text: string) =>
            t.write(text, () => {
                scan(false);
                if (autoScrollRef.current) t.scrollToBottom();
            });
        out(getRawBuffer());
        term.current = t;
        fit.current = f;

        const offScroll = onScrollToBottom(() => t.scrollToBottom());
        const off = onRaw(text => {
            if (text === null) clearTerminal(t);
            else out(text);
        });
        // Shell mode: whatever is typed or pasted goes to the device.
        // The typed line is collected here so that it also shows up in the sequence chart.
        let typed = '';
        const track = (data: string) => {
            // Cursor keys and other escape sequences are not part of the line.
            if (data.startsWith('\x1b')) return;
            [...data].forEach(c => {
                if (c === '\r' || c === '\n') {
                    if (typed.trim()) appendTx(typed.trim());
                    typed = '';
                } else if (c === '\x7f' || c === '\b')
                    typed = typed.slice(0, -1);
                else if (c === '\x03' || c === '\x15') typed = '';
                else if (c.charCodeAt(0) >= 32) typed += c;
            });
        };
        const keys = t.onData(data => {
            if (lineModeRef.current) return;
            write(data)
                .then(() => track(data))
                .catch(e =>
                    dispatch(
                        actions.setStatus(`Send error: ${(e as Error).message}`)
                    )
                );
        });
        // Ctrl/Cmd+C copies a selection, Ctrl/Cmd+A selects all.
        t.attachCustomKeyEventHandler(event => {
            const mac = process.platform === 'darwin';
            if (
                ((!mac && event.ctrlKey) || (mac && event.metaKey)) &&
                !event.repeat &&
                event.type === 'keydown'
            ) {
                if (event.code === 'KeyC' && t.hasSelection()) {
                    clipboard.writeText(t.getSelection().trim(), 'clipboard');
                    t.clearSelection();
                    event.preventDefault();
                    return false;
                }
                if (event.code === 'KeyF') {
                    setSearchOpen(true);
                    event.preventDefault();
                    return false;
                }
                if (event.code === 'KeyA') {
                    t.selectAll();
                    event.preventDefault();
                    return false;
                }
            }
            return true;
        });
        const resize = new ResizeObserver(() => {
            try {
                f.fit();
            } catch {
                // hidden while the tab is not shown
            }
        });
        resize.observe(host.current);

        return () => {
            resize.disconnect();
            keys.dispose();
            results.dispose();
            search.current = undefined;
            off();
            offScroll();
            t.dispose();
            term.current = undefined;
            rescan.current = undefined;
        };
    }, [dispatch]);

    // Editing the texts highlights the lines that are in the terminal already.
    useEffect(() => {
        rescan.current?.(true);
    }, [patternKey]);

    // Ctrl/Cmd+F opens the search bar wherever the focus is on this tab.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const mac = process.platform === 'darwin';
            if (
                (mac ? e.metaKey : e.ctrlKey) &&
                e.code === 'KeyF' &&
                !e.altKey
            ) {
                e.preventDefault();
                setSearchOpen(true);
                searchInput.current?.focus();
                searchInput.current?.select();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
        if (searchOpen) {
            searchInput.current?.focus();
            searchInput.current?.select();
        }
    }, [searchOpen]);

    const find = (backwards = false, incremental = false) => {
        if (!query) {
            search.current?.clearDecorations();
            setFound(undefined);
            return;
        }
        const opts = { decorations: SEARCH_DECORATIONS, incremental };
        if (backwards) search.current?.findPrevious(query, opts);
        else search.current?.findNext(query, opts);
    };

    const closeSearch = () => {
        setSearchOpen(false);
        search.current?.clearDecorations();
        setFound(undefined);
        if (lineModeRef.current) input.current?.focus();
        else term.current?.focus();
    };

    // Line mode types into the input line, not into the terminal.
    useEffect(() => {
        if (term.current) term.current.options.disableStdin = lineMode;
        if (lineMode) input.current?.focus();
        else term.current?.focus();
        fit.current?.fit();
    }, [lineMode]);

    useEffect(() => {
        const onFocus = () =>
            lineModeRef.current
                ? input.current?.focus()
                : term.current?.focus();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, []);

    const send = () => {
        const text = cmdLine.trim();
        if (!text) return;
        dispatch(sendText(text));
        if (options.clearOnSend) setCmdLine('');
        setHistoryPos(-1);
    };

    const recall = (dir: -1 | 1) => {
        const next = Math.max(
            -1,
            Math.min(history.length - 1, historyPos - dir)
        );
        if (next === historyPos) return;
        setHistoryPos(next);
        setCmdLine(next === -1 ? '' : history[history.length - 1 - next]);
    };

    return (
        <div className="atcmder-terminal">
            {lineMode && (
                <div className="atcmder-prompt-bar">
                    <span className="atcmder-prompt-gt">&gt;</span>
                    <input
                        ref={input}
                        className="atcmder-prompt-field"
                        type="text"
                        spellCheck={false}
                        autoComplete="off"
                        autoCapitalize="off"
                        placeholder="Type and press Enter to send"
                        value={cmdLine}
                        onChange={e => {
                            setHistoryPos(-1);
                            setCmdLine(e.target.value);
                        }}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                                send();
                            else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                recall(-1);
                            } else if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                recall(1);
                            } else if (e.ctrlKey && e.key === 'u') {
                                setCmdLine('');
                                setHistoryPos(-1);
                            }
                        }}
                    />
                    <button type="button" onClick={send}>
                        Send
                    </button>
                </div>
            )}
            <div className="atcmder-term-body">
                <div
                    ref={host}
                    className="atcmder-xterm"
                    onClick={() =>
                        lineMode
                            ? input.current?.focus()
                            : term.current?.focus()
                    }
                />
                {searchOpen && (
                    <div className="atcmder-search">
                        <input
                            ref={searchInput}
                            type="text"
                            spellCheck={false}
                            placeholder="Find"
                            value={query}
                            onChange={e => {
                                const v = e.target.value;
                                setQuery(v);
                                if (!v) {
                                    search.current?.clearDecorations();
                                    setFound(undefined);
                                } else
                                    search.current?.findNext(v, {
                                        decorations: SEARCH_DECORATIONS,
                                        incremental: true,
                                    });
                            }}
                            onKeyDown={e => {
                                if (e.key === 'Enter') find(e.shiftKey);
                                else if (e.key === 'Escape') closeSearch();
                            }}
                        />
                        <span className="atcmder-search-count">
                            {query
                                ? found
                                    ? `${found.index + 1}/${found.count}`
                                    : 'No results'
                                : ''}
                        </span>
                        <button
                            type="button"
                            title="Previous (Shift+Enter)"
                            onClick={() => find(true)}
                        >
                            ↑
                        </button>
                        <button
                            type="button"
                            title="Next (Enter)"
                            onClick={() => find()}
                        >
                            ↓
                        </button>
                        <button
                            type="button"
                            title="Close (Esc)"
                            onClick={closeSearch}
                        >
                            ✕
                        </button>
                    </div>
                )}
                {lineMode && (
                    <button
                        type="button"
                        className="atcmder-clear-console"
                        onClick={() => clearRaw()}
                    >
                        clear console
                    </button>
                )}
            </div>
        </div>
    );
};
