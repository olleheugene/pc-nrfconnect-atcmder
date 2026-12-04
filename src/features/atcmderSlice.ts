/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import type {
    AppThunk,
    NrfConnectState,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import {
    persistSerialPortOptions,
    selectedDevice,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import {
    type NrfutilDevice,
    NrfutilDeviceLib,
} from '@nordicsemiconductor/pc-nrfconnect-shared/nrfutil/device';
import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import fs from 'fs';

import { type FamilySetting } from '../core/atCatalog';
import {
    CommandItem,
    defaultGroups,
    AT_SLOTS,
    MAX_GROUPS,
    MIN_GROUPS,
    PAGE_SIZE,
    padToPage,
    parseCommandList,
    serializeCommandList,
} from '../core/commandList';
import { asciiToHex, hexTextToBytes, hexToAscii, isHexText } from '../core/hex';
import { LINE_ENDINGS, LineEndingName } from '../core/lineEnding';
import * as serial from '../core/serial';
import { appendInfo, appendTx } from '../core/terminalStore';

export interface Options {
    historyMax: number;
    autoConnect: boolean;
    /* Which nRF91 AT command list to show; auto follows the selected device. */
    modemFamily: FamilySetting;
    /* Shell mode of the terminal: every key goes to the device at once; false is Line mode. */
    charMode: boolean;
    /* Line mode: empty the input line after sending. */
    clearOnSend: boolean;
    /* Shell mode: the device echoes what is sent (otherwise the terminal shows it itself). */
    echoOnShell: boolean;
    /* Sequential send: wait after each command, in ms (0 - 10000). */
    sequenceIntervalMs: number;
    /* Terminal: jump to the newest output whenever something is received. */
    autoScroll: boolean;
    /* Terminal: every output line starts with the time it arrived. */
    timestamp: boolean;
    /* Serial number of the J-Link probe that resets the device; empty: the selected device or the only probe. */
    resetProbe: string;
}

export interface CustomCommand {
    id: string;
    text: string;
    description: string;
    /* Group (category chip) it is listed under; 'Custom' when empty. */
    group?: string;
}

export interface HighlightItem {
    text: string;
    enabled: boolean;
}
export const HIGHLIGHT_SLOTS = 10;
const emptyHighlights = (): HighlightItem[] =>
    Array.from({ length: HIGHLIGHT_SLOTS }, () => ({
        text: '',
        enabled: true,
    }));

export interface AtcmderState {
    /* Terminal lines containing one of these (enabled) texts are highlighted. */
    highlights: HighlightItem[];
    settings: serial.SerialSettings;
    lineEnding: LineEndingName;
    connected: boolean;
    connecting: boolean;
    resetting: boolean;
    /* Set while the port is open elsewhere with different settings. */
    conflict: boolean;
    ports: string[];
    status: string;
    groups: CommandItem[][];
    currentGroup: number;
    page: number;
    /* Page of the slot view in the AT COMMANDS tab. Not persisted. */
    atPage: number;
    /* Slot (index in the current group) that the next chosen AT command goes to. Not persisted. */
    targetSlot?: number;
    sequenceRunning: boolean;
    sequenceStep?: { current: number; total: number };
    /* Set while a file is streamed to the device (bytes sent / bytes in the file). Not persisted. */
    streaming?: { sent: number; total: number };
    history: string[];
    /* AT commands the user added to the AT COMMANDS list. */
    customCommands: CustomCommand[];
    options: Options;
}

const STORAGE_KEY = 'atcmder.state.v1';

const initialState: AtcmderState = {
    settings: {
        port: '',
        baudRate: 115200,
    },
    lineEnding: 'CRLF',
    connected: false,
    connecting: false,
    resetting: false,
    conflict: false,
    ports: [],
    status: 'Disconnected',
    groups: defaultGroups(),
    currentGroup: 0,
    page: 0,
    atPage: 0,
    sequenceRunning: false,
    history: [],
    customCommands: [],
    highlights: emptyHighlights(),
    options: {
        historyMax: 50,
        autoConnect: false,
        modemFamily: 'auto',
        charMode: true,
        clearOnSend: true,
        echoOnShell: true,
        sequenceIntervalMs: 1000,
        autoScroll: true,
        timestamp: false,
        resetProbe: '',
    },
};

const load = (): AtcmderState => {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
        if (saved) {
            const groups: CommandItem[][] =
                Array.isArray(saved.groups) && saved.groups.length >= MIN_GROUPS
                    ? saved.groups.map((g: CommandItem[]) => padToPage(g))
                    : initialState.groups;
            return {
                ...initialState,
                settings: serial.normalizeSettings(
                    saved.settings,
                    initialState.settings
                ),
                lineEnding:
                    saved.lineEnding === 'CR+LF'
                        ? 'CRLF'
                        : saved.lineEnding in LINE_ENDINGS
                        ? saved.lineEnding
                        : initialState.lineEnding,
                groups,
                // Groups can no longer be switched in the UI, so always start on the first one.
                currentGroup: 0,
                history: saved.history ?? [],
                highlights: emptyHighlights().map((empty, i) => {
                    const h = saved.highlights?.[i];
                    return h && typeof h.text === 'string'
                        ? { text: h.text, enabled: h.enabled !== false }
                        : empty;
                }),
                customCommands: Array.isArray(saved.customCommands)
                    ? saved.customCommands.filter(
                          (c: CustomCommand) =>
                              c && typeof c.text === 'string' && c.text
                      )
                    : [],
                options: {
                    ...initialState.options,
                    ...saved.options,
                    // Shell became the default mode: apply it once to settings saved before that.
                    ...(saved.shellDefault ? {} : { charMode: true }),
                },
            };
        }
    } catch {
        // storage unavailable or corrupt - start fresh
    }
    return initialState;
};

/* Persists what the Python app kept in its YAML settings, lists and history files. */
export const persist = (s: AtcmderState) => {
    try {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                settings: s.settings,
                lineEnding: s.lineEnding,
                groups: s.groups,
                currentGroup: s.currentGroup,
                history: s.history,
                customCommands: s.customCommands,
                highlights: s.highlights,
                shellDefault: true,
                options: s.options,
            })
        );
    } catch {
        // best effort
    }
};

const slice = createSlice({
    name: 'atcmder',
    initialState: load(),
    reducers: {
        setSettings(
            state,
            { payload }: PayloadAction<Partial<serial.SerialSettings>>
        ) {
            state.settings = { ...state.settings, ...payload };
        },
        replaceSettings(
            state,
            { payload }: PayloadAction<serial.SerialSettings>
        ) {
            state.settings = payload;
        },
        setLineEnding(state, { payload }: PayloadAction<LineEndingName>) {
            state.lineEnding = payload;
        },
        /* Adds a custom AT command, or changes the one with the given id. */
        saveCustomCommand(
            state,
            {
                payload,
            }: PayloadAction<Omit<CustomCommand, 'id'> & { id?: string }>
        ) {
            const text = payload.text.trim();
            if (!text) return;
            const entry = {
                id: payload.id ?? `${Date.now()}-${Math.random()}`,
                text,
                description: payload.description.trim(),
                group: payload.group?.trim() || undefined,
            };
            const at = state.customCommands.findIndex(c => c.id === entry.id);
            if (at >= 0) state.customCommands[at] = entry;
            else state.customCommands.push(entry);
        },
        /* Adds commands read from a file; ones that exist already are skipped. */
        addCustomCommands(
            state,
            {
                payload,
            }: PayloadAction<
                { text: string; description: string; group?: string }[]
            >
        ) {
            payload.forEach(c => {
                if (state.customCommands.some(x => x.text === c.text)) return;
                state.customCommands.push({
                    id: `${Date.now()}-${Math.random()}`,
                    ...c,
                });
            });
        },
        removeCustomCommand(state, { payload }: PayloadAction<string>) {
            state.customCommands = state.customCommands.filter(
                c => c.id !== payload
            );
        },
        setHighlight(
            state,
            {
                payload,
            }: PayloadAction<{ index: number; changes: Partial<HighlightItem> }>
        ) {
            const item = state.highlights[payload.index];
            if (item) Object.assign(item, payload.changes);
        },
        setOptions(state, { payload }: PayloadAction<Partial<Options>>) {
            state.options = { ...state.options, ...payload };
        },
        setPorts(state, { payload }: PayloadAction<string[]>) {
            state.ports = payload;
        },
        setStatus(state, { payload }: PayloadAction<string>) {
            state.status = payload;
        },
        setConnection(
            state,
            {
                payload,
            }: PayloadAction<{ connected: boolean; connecting?: boolean }>
        ) {
            state.connected = payload.connected;
            state.connecting = payload.connecting ?? false;
        },
        setResetting(state, { payload }: PayloadAction<boolean>) {
            state.resetting = payload;
        },
        setConflict(state, { payload }: PayloadAction<boolean>) {
            state.conflict = payload;
        },
        setCurrentGroup(state, { payload }: PayloadAction<number>) {
            if (payload >= 0 && payload < state.groups.length) {
                state.currentGroup = payload;
                state.page = 0;
                state.atPage = 0;
                state.targetSlot = undefined;
            }
        },
        setGroupCount(state, { payload }: PayloadAction<number>) {
            const count = Math.max(MIN_GROUPS, Math.min(MAX_GROUPS, payload));
            while (state.groups.length < count)
                state.groups.push(padToPage([]));
            state.groups.length = count;
            state.currentGroup = Math.min(state.currentGroup, count - 1);
        },
        /* Opens a page of the AT COMMANDS slots, creating the entries it needs. */
        setAtPage(state, { payload }: PayloadAction<number>) {
            const page = Math.max(0, payload);
            const list = state.groups[state.currentGroup];
            const needed = Math.ceil(((page + 1) * AT_SLOTS) / PAGE_SIZE);
            if (list.length < needed * PAGE_SIZE)
                state.groups[state.currentGroup] = padToPage(list, needed);
            state.atPage = page;
        },
        setPage(state, { payload }: PayloadAction<number>) {
            const pages = state.groups[state.currentGroup].length / PAGE_SIZE;
            state.page = Math.max(0, Math.min(pages - 1, payload));
        },
        addPage(state) {
            const list = state.groups[state.currentGroup];
            state.groups[state.currentGroup] = padToPage(
                list,
                list.length / PAGE_SIZE + 1
            );
            state.page =
                state.groups[state.currentGroup].length / PAGE_SIZE - 1;
        },
        /* Deletes one page of `perPage` slots; the slots behind it move up. At least one page is kept. */
        removePage(
            state,
            { payload }: PayloadAction<{ page: number; perPage: number }>
        ) {
            const list = state.groups[state.currentGroup];
            const from = payload.page * payload.perPage;
            const kept = list
                .filter((_, n) => n < from || n >= from + payload.perPage)
                .map((item, n) => ({ ...item, index: n }));
            const next = padToPage(kept);
            state.groups[state.currentGroup] = next;
            state.page = Math.min(state.page, next.length / PAGE_SIZE - 1);
            state.atPage = Math.min(
                state.atPage,
                Math.ceil(next.length / AT_SLOTS) - 1
            );
            state.targetSlot = undefined;
        },
        updateItem(
            state,
            {
                payload,
            }: PayloadAction<{ index: number; changes: Partial<CommandItem> }>
        ) {
            const item = state.groups[state.currentGroup][payload.index];
            if (item) Object.assign(item, payload.changes);
        },
        /* Puts commands into the first empty rows of the current group, adding pages as needed. */
        addCommands(
            state,
            { payload }: PayloadAction<{ text: string; time?: number }[]>
        ) {
            let list = state.groups[state.currentGroup];
            payload.forEach(cmd => {
                let slot = list.find(i => !i.title.text);
                if (!slot) {
                    list = padToPage(list, list.length / PAGE_SIZE + 1);
                    state.groups[state.currentGroup] = list;
                    slot = list.find(i => !i.title.text);
                }
                if (slot) {
                    slot.title.text = cmd.text;
                    slot.title.disabled = false;
                    slot.hexmode = false;
                    slot.time = cmd.time ?? 1;
                }
            });
        },
        /* Moves the command of one slot to another position; the slots in between shift by one. */
        moveSlot(
            state,
            { payload }: PayloadAction<{ from: number; to: number }>
        ) {
            const list = state.groups[state.currentGroup];
            const { from, to } = payload;
            if (from === to || !list[from] || !list[to]) return;
            const [moved] = list.splice(from, 1);
            list.splice(to, 0, moved);
            list.forEach((item, n) => {
                item.index = n;
            });
            state.targetSlot = to;
        },
        setTargetSlot(state, { payload }: PayloadAction<number | undefined>) {
            state.targetSlot = payload;
        },
        /*
         * Puts a command into the selected slot, or the first empty one. The selection then moves on to
         * the next empty slot, so picking several commands fills the slots one after another.
         */
        placeCommand(
            state,
            {
                payload,
            }: PayloadAction<{ text: string; time?: number; slot?: number }>
        ) {
            let list = state.groups[state.currentGroup];
            // A dropped command goes where it was dropped, otherwise to the selected or first empty slot.
            const wanted = payload.slot ?? state.targetSlot;
            let idx =
                wanted !== undefined && list[wanted]
                    ? wanted
                    : list.findIndex(i => !i.title.text);
            if (idx < 0) {
                idx = list.length;
                list = padToPage(list, list.length / PAGE_SIZE + 1);
                state.groups[state.currentGroup] = list;
            }
            const slot = list[idx];
            slot.title.text = payload.text;
            slot.title.disabled = false;
            slot.hexmode = false;
            slot.time = payload.time ?? 1;
            const next = list.findIndex((i, n) => n > idx && !i.title.text);
            state.targetSlot = next >= 0 ? next : undefined;
            state.page = Math.floor(idx / PAGE_SIZE);
            state.atPage = Math.floor(idx / AT_SLOTS);
        },
        /* Replaces the current group with these commands (all checked for a sequential send). */
        loadCommands(
            state,
            { payload }: PayloadAction<{ text: string; time?: number }[]>
        ) {
            const items: CommandItem[] = payload.map((c, index) => ({
                index,
                checked: true,
                title: { text: c.text, disabled: false },
                time: c.time ?? 1,
                hexmode: false,
            }));
            state.groups[state.currentGroup] = padToPage(items);
            state.page = 0;
            state.atPage = 0;
        },
        replaceGroup(
            state,
            { payload }: PayloadAction<{ group: number; items: CommandItem[] }>
        ) {
            state.groups[payload.group] = payload.items;
            if (payload.group === state.currentGroup) {
                state.page = 0;
                state.atPage = 0;
            }
        },
        setSequence(
            state,
            {
                payload,
            }: PayloadAction<{
                running: boolean;
                step?: { current: number; total: number };
            }>
        ) {
            state.sequenceRunning = payload.running;
            state.sequenceStep = payload.step;
        },
        setStreaming(
            state,
            { payload }: PayloadAction<{ sent: number; total: number } | undefined>
        ) {
            state.streaming = payload;
        },
        pushHistory(state, { payload }: PayloadAction<string>) {
            state.history = [
                ...state.history.filter(h => h !== payload),
                payload,
            ].slice(-state.options.historyMax);
        },
        clearHistory(state) {
            state.history = [];
        },
    },
});

export const { actions } = slice;
export const { reducer } = slice;

type RootState = NrfConnectState<unknown> & { app: AtcmderState };
export const selectAtcmder = (state: RootState) => state.app;

/* ---- thunks ---- */

export const refreshPorts =
    (): AppThunk<RootState, Promise<void>> => async dispatch => {
        try {
            dispatch(actions.setPorts(await serial.listPorts()));
        } catch (e) {
            dispatch(
                actions.setStatus(
                    `Could not list ports: ${(e as Error).message}`
                )
            );
        }
    };

const onPortClosed =
    (dispatch: (a: unknown) => void, getState: () => RootState) =>
    (reason?: string) => {
        dispatch(actions.setConnection({ connected: false }));
        dispatch(
            actions.setStatus(
                reason ? `Disconnected: ${reason}` : 'Disconnected'
            )
        );
        if (selectAtcmder(getState()).sequenceRunning) stopSequence();
        stopStream();
    };

/* Used by ConflictingSettingsDialog once it has opened the port with overwritten settings. */
export const adoptPort =
    (
        port: Parameters<typeof serial.attach>[0]
    ): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const { settings } = selectAtcmder(getState());
        await serial.attach(
            port,
            settings,
            onPortClosed(dispatch as never, getState)
        );
        dispatch(actions.setConflict(false));
        dispatch(actions.setConnection({ connected: true }));
        dispatch(
            actions.setStatus(
                `Connected to ${settings.port} @ ${settings.baudRate} bps`
            )
        );
        dispatch(persistSerialPortOptions(serial.toOpenOptions(settings)));
    };

export const connectSerial =
    (overwrite = false): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const { settings, connecting } = selectAtcmder(getState());
        if (connecting || !settings.port) {
            if (!settings.port)
                dispatch(actions.setStatus('Select a serial port first'));
            return;
        }
        dispatch(actions.setConnection({ connected: false, connecting: true }));
        try {
            await serial.connect(
                settings,
                onPortClosed(dispatch as never, getState),
                overwrite
            );
            dispatch(actions.setConnection({ connected: true }));
            dispatch(
                actions.setStatus(
                    `Connected to ${settings.port} @ ${settings.baudRate} bps`
                )
            );
            appendInfo(
                `--- Connected to ${settings.port} @ ${settings.baudRate} bps ---`
            );
            // Remembered per device, so the settings come back when the device is selected again.
            dispatch(persistSerialPortOptions(serial.toOpenOptions(settings)));
        } catch (e) {
            dispatch(actions.setConnection({ connected: false }));
            if (e instanceof serial.ConflictingSettingsError) {
                // Normally the app that opened the port first decides: join it with its settings.
                try {
                    const joined = await serial.joinActive(
                        settings,
                        onPortClosed(dispatch as never, getState)
                    );
                    dispatch(actions.replaceSettings(joined));
                    dispatch(actions.setConnection({ connected: true }));
                    const text = `${joined.port} @ ${joined.baudRate} bps`;
                    dispatch(
                        actions.setStatus(
                            `Connected to ${text} (settings of the other app)`
                        )
                    );
                    appendInfo(
                        `--- Connected to ${text}; the port was open in another app, its settings are used ---`
                    );
                    dispatch(
                        persistSerialPortOptions(serial.toOpenOptions(joined))
                    );
                    return;
                } catch {
                    // Not possible: let the user choose.
                }
                dispatch(actions.setConflict(true));
                dispatch(
                    actions.setStatus(
                        `${settings.port} is open with different settings`
                    )
                );
            } else {
                const reason = (e as Error).message;
                dispatch(
                    actions.setStatus(
                        `Could not open ${settings.port}: ${reason}`
                    )
                );
                // The reason is also written to the terminal together with the options that were
                // used, so that it can be read in full and copied.
                appendInfo(
                    `--- Could not open ${
                        settings.port
                    }: ${reason} (options: ${JSON.stringify(
                        serial.toOpenOptions(settings)
                    )}) ---`
                );
            }
        }
    };

export const disconnectSerial =
    (): AppThunk<RootState, Promise<void>> => async dispatch => {
        stopSequence();
        stopStream();
        try {
            await serial.disconnect();
        } catch {
            // already closed
        }
        dispatch(actions.setConnection({ connected: false }));
        dispatch(actions.setStatus('Disconnected'));
        appendInfo('--- Disconnected ---');
    };

export const toggleConnection =
    (): AppThunk<RootState, Promise<void>> => async (dispatch, getState) => {
        if (selectAtcmder(getState()).connected)
            await dispatch(disconnectSerial());
        else await dispatch(connectSerial());
    };

/*
 * Resets a device over J-Link using nrfutil device: the J-Link probe that is given or, without one,
 * the selected device. A board whose J-Link and serial port are separate devices needs the probe.
 */
export const resetDevice =
    (probe?: NrfutilDevice): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const device = probe ?? selectedDevice(getState());
        if (!device?.traits?.jlink || !device.serialNumber) {
            dispatch(
                actions.setStatus(
                    'Error: Selected device does not support J-Link reset'
                )
            );
            return;
        }
        if (selectAtcmder(getState()).resetting) return;
        dispatch(actions.setResetting(true));
        dispatch(actions.setStatus('Resetting device via J-Link...'));
        try {
            await NrfutilDeviceLib.reset(device);
            dispatch(actions.setStatus('Device reset via J-Link'));
            appendInfo('--- Device reset (J-Link) ---');
        } catch (e) {
            const reason = (e as Error).message || String(e);
            dispatch(actions.setStatus(`Reset failed: ${reason}`));
            appendInfo(`--- Device reset failed: ${reason} ---`);
        } finally {
            dispatch(actions.setResetting(false));
        }
    };

/* Writes the line (ASCII + line ending) or the bytes (HEX) and echoes it into the terminal. */
const transmit =
    (text: string, hex: boolean): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const state = selectAtcmder(getState());
        if (!serial.isOpen()) {
            dispatch(actions.setStatus('Error: Not connected to serial port'));
            throw new Error('Not connected');
        }
        const bytes = hex
            ? hexTextToBytes(text)
            : Buffer.from(text + LINE_ENDINGS[state.lineEnding], 'utf8');
        await serial.write(bytes, hex ? 'hex' : 'text');
        appendTx(hex ? `HEX: ${text}` : text);
        if (!hex) dispatch(actions.pushHistory(text));
    };

export const sendText =
    (text: string, hex = false): AppThunk<RootState, Promise<void>> =>
    async dispatch => {
        if (!text) {
            dispatch(actions.setStatus('Error: No command to send'));
            return;
        }
        try {
            await dispatch(transmit(text, hex));
        } catch (e) {
            dispatch(actions.setStatus(`Send error: ${(e as Error).message}`));
        }
    };

export const sendItem =
    (rowIndex: number): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const s = selectAtcmder(getState());
        const item = s.groups[s.currentGroup][s.page * PAGE_SIZE + rowIndex];
        if (item) await dispatch(sendText(item.title.text, item.hexmode));
    };

/* Switches a row between ASCII and HEX, converting the text like the Python app's HEX/ASCII button. */
export const toggleHexMode =
    (rowIndex: number): AppThunk<RootState> =>
    (dispatch, getState) => {
        const s = selectAtcmder(getState());
        const i = s.page * PAGE_SIZE + rowIndex;
        const item = s.groups[s.currentGroup][i];
        if (!item) return;
        const text = item.title.text;
        const next = item.hexmode
            ? {
                  hexmode: false,
                  title: {
                      ...item.title,
                      text:
                          isHexText(text) && text.trim()
                              ? hexToAscii(text)
                              : text,
                  },
              }
            : {
                  hexmode: true,
                  title: {
                      ...item.title,
                      text:
                          isHexText(text) && text.trim()
                              ? text
                              : asciiToHex(text),
                  },
              };
        dispatch(actions.updateItem({ index: i, changes: next }));
    };

let streamAbort: AbortController | undefined;

export const stopStream = () => streamAbort?.abort();

const STREAM_CHUNK = 256;
const STREAM_REPORT_MS = 100;

/*
 * Sends a file to the device as it is, from the first to the last byte. The data is written in small
 * pieces at the pace of the baud rate, so that the device (and the port's buffer) is not flooded.
 */
export const streamFile =
    (filePath: string): AppThunk<RootState, Promise<void>> =>
    async (dispatch, getState) => {
        const s = selectAtcmder(getState());
        if (!serial.isOpen()) {
            dispatch(actions.setStatus('Error: Not connected to serial port'));
            return;
        }
        if (s.streaming || streamAbort) return;
        const name = filePath.split(/[\\/]/).pop() ?? filePath;
        const abort = new AbortController();
        streamAbort = abort;
        try {
            const data = await fs.promises.readFile(filePath);
            const total = data.length;
            // A byte takes about 11 bit times with start, stop and parity bit.
            const msPerByte = (11 * 1000) / s.settings.baudRate;
            appendInfo(`--- Streaming ${name} (${total} bytes) ---`);
            dispatch(actions.setStreaming({ sent: 0, total }));
            dispatch(actions.setStatus(`Streaming ${name}...`));
            const began = Date.now();
            let reported = 0;
            let sent = 0;
            while (sent < total && !abort.signal.aborted) {
                const chunk = data.subarray(sent, sent + STREAM_CHUNK);
                // eslint-disable-next-line no-await-in-loop
                await serial.writeRaw(chunk);
                sent += chunk.length;
                const due = began + sent * msPerByte - Date.now();
                if (due > 0)
                    // eslint-disable-next-line no-await-in-loop
                    await wait(due, abort.signal);
                if (Date.now() - reported >= STREAM_REPORT_MS || sent === total) {
                    reported = Date.now();
                    dispatch(actions.setStreaming({ sent, total }));
                }
            }
            const seconds = ((Date.now() - began) / 1000).toFixed(1);
            if (sent < total) {
                appendInfo(
                    `--- Streaming stopped after ${sent} of ${total} bytes ---`
                );
                dispatch(actions.setStatus('Streaming stopped'));
            } else {
                appendInfo(`--- Streamed ${total} bytes in ${seconds} s ---`);
                dispatch(actions.setStatus(`Streamed ${name}`));
            }
        } catch (e) {
            const reason = (e as Error).message || String(e);
            appendInfo(`--- Streaming failed: ${reason} ---`);
            dispatch(actions.setStatus(`Streaming failed: ${reason}`));
        } finally {
            streamAbort = undefined;
            dispatch(actions.setStreaming(undefined));
        }
    };

let sequenceAbort: AbortController | undefined;

export const stopSequence = () => sequenceAbort?.abort();

const wait = (ms: number, signal: AbortSignal) =>
    new Promise<void>(resolve => {
        const t = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
        });
    });

/* Sends every checked, non-empty command of the current page, waiting `time` seconds after each. */
export const runSequence =
    (): AppThunk<RootState, Promise<void>> => async (dispatch, getState) => {
        const s = selectAtcmder(getState());
        if (!serial.isOpen()) {
            dispatch(actions.setStatus('Not connected to serial port'));
            return;
        }
        const rows = s.groups[s.currentGroup]
            .slice(s.page * PAGE_SIZE, (s.page + 1) * PAGE_SIZE)
            .filter(i => i.checked && i.title.text && !i.title.disabled);
        if (rows.length === 0) {
            dispatch(
                actions.setStatus('No commands selected for sequential send')
            );
            return;
        }

        sequenceAbort = new AbortController();
        const { signal } = sequenceAbort;
        let message = 'Sequential send completed';
        try {
            for (let n = 0; n < rows.length && !signal.aborted; n += 1) {
                const item = rows[n];
                dispatch(
                    actions.setSequence({
                        running: true,
                        step: { current: n + 1, total: rows.length },
                    })
                );
                dispatch(
                    actions.setStatus(
                        `Sequential Send [${n + 1}/${rows.length}] (${
                            item.hexmode ? 'HEX' : 'ASCII'
                        }): ${item.title.text} (interval: ${
                            s.options.sequenceIntervalMs
                        } ms)`
                    )
                );
                // eslint-disable-next-line no-await-in-loop
                await dispatch(transmit(item.title.text, item.hexmode));
                // eslint-disable-next-line no-await-in-loop
                await wait(s.options.sequenceIntervalMs, signal);
            }
            if (signal.aborted) message = 'Sequential send stopped';
        } catch (e) {
            message = `Sequential send failed: ${(e as Error).message}`;
        } finally {
            sequenceAbort = undefined;
            dispatch(actions.setSequence({ running: false }));
            dispatch(actions.setStatus(message));
        }
    };

export const loadGroupFromFile =
    (group: number, file: string): AppThunk<RootState> =>
    dispatch => {
        try {
            dispatch(
                actions.replaceGroup({
                    group,
                    items: parseCommandList(fs.readFileSync(file, 'utf8')),
                })
            );
            dispatch(actions.setStatus(`Loaded ${file}`));
        } catch (e) {
            dispatch(
                actions.setStatus(
                    `Invalid command list: ${(e as Error).message}`
                )
            );
        }
    };

export const saveGroupToFile =
    (file: string): AppThunk<RootState> =>
    (dispatch, getState) => {
        const s = selectAtcmder(getState());
        try {
            fs.writeFileSync(
                file,
                serializeCommandList(s.groups[s.currentGroup]),
                'utf8'
            );
            dispatch(actions.setStatus(`Saved ${file}`));
        } catch (e) {
            dispatch(
                actions.setStatus(`Could not save: ${(e as Error).message}`)
            );
        }
    };
