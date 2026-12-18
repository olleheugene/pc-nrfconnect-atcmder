/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* Side panel as in the Serial Terminal app: serial port and settings, terminal mode, write to file. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { dialog, getCurrentWindow } from '@electron/remote';
import {
    Button,
    ConflictingSettingsDialog,
    Dropdown,
    type DropdownItem,
    getPersistedTerminalSettings,
    Group,
    NumberInput,
    NumberInputWithDropdown,
    persistTerminalSettings,
    selectedDevice,
    SidePanel,
    StateSelector,
    Toggle,
    truncateMiddle,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import fs from 'fs';

import {
    type NrfutilDevice,
    NrfutilDeviceLib,
} from '@nordicsemiconductor/pc-nrfconnect-shared/nrfutil/device';

import { familyFromBoard } from '../core/atCatalog';
import { stripAnsi } from '../core/ansi';
import { LINE_ENDINGS, LineEndingName } from '../core/lineEnding';
import {
    clearRaw,
    scrollToBottom,
    getRawBuffer,
    listPorts,
    normalizeSettings,
    onRaw,
    type Parity,
    setTimestamps,
    setTxEcho,
    toOpenOptions,
} from '../core/serial';
import {
    actions,
    adoptPort,
    connectSerial,
    loadGroupFromFile,
    persist,
    resetDevice,
    saveGroupToFile,
    stopStream,
    streamFile,
    toggleConnection,
} from '../features/atcmderSlice';
import { useAtcmder, useAtcmderDispatch } from '../features/hooks';
import UpdateDialog from '../features/UpdateDialog';
import {
    convertToDropDownItems,
    convertToNumberDropDownItems,
    getSelectedDropdownItem,
} from './dataConstructors';

const BAUD_RATES = [
    1_000_000, 921600, 460800, 230400, 115200, 57600, 38400, 19200, 9600, 4800,
    2400, 1800, 1200, 600, 300, 200, 150, 134, 110, 75, 50,
];

const toOnOff = (item: DropdownItem) =>
    ['on', 'off'].includes(item.value) ? item.value === 'on' : undefined;
const toValue = (list: string[], item: DropdownItem) =>
    list.includes(item.value) ? item.value : undefined;

const LINE_ENDING_ITEMS = convertToDropDownItems<LineEndingName>(
    Object.keys(LINE_ENDINGS) as LineEndingName[],
    false
);
const MODES = ['Line', 'Shell'];

export default () => {
    const dispatch = useAtcmderDispatch();
    const state = useAtcmder();
    // Saves settings, command lists and history whenever they change, whichever tab is open.
    useEffect(() => persist(state), [state]);
    const {
        settings,
        lineEnding,
        conflict,
        connected,
        connecting,
        resetting,
        status,
    } = state;
    const { options } = state;

    // The Clear Terminal button is coloured while the terminal has text.
    const [hasText, setHasText] = useState(() => getRawBuffer().length > 0);
    useEffect(
        () =>
            onRaw(text => {
                if (text === null) setHasText(false);
                else if (text) setHasText(true);
            }),
        []
    );

    // What the terminal shows for what is sent: the line in Line mode, the characters in Shell mode
    // when the device does not echo them itself.
    useEffect(() => {
        if (!options.charMode) setTxEcho('line');
        else setTxEcho(options.echoOnShell ? 'off' : 'chars');
    }, [options.charMode, options.echoOnShell]);
    useEffect(() => setTimestamps(options.timestamp), [options.timestamp]);

    // With a device selected in nRF Connect's device selector, its serial ports are the choices.
    const device = useSelector(selectedDevice);
    const devicePorts = useMemo(
        () =>
            (device?.serialPorts ?? []).flatMap(p =>
                p.comName ? [p.comName] : []
            ),
        [device]
    );
    // A device that nRF Connect lists without serial ports (for example a plain USB-UART adapter):
    // the ports of the computer are offered, those with the device's serial number in their name first.
    const [systemPorts, setSystemPorts] = useState<string[]>([]);
    useEffect(() => {
        if (!device || devicePorts.length > 0) {
            setSystemPorts([]);
            return undefined;
        }
        let cancelled = false;
        listPorts()
            .then(all => {
                if (cancelled) return;
                const own = all.filter(
                    p =>
                        !!device.serialNumber && p.includes(device.serialNumber)
                );
                setSystemPorts(own.length > 0 ? own : all);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [device, devicePorts]);
    const choices = devicePorts.length > 0 ? devicePorts : systemPorts;
    const deviceKey = choices.join('|');
    useEffect(() => {
        // A port that is not one of the device's is replaced by the first one, so that a port left
        // over from another device is not taken for the selected one.
        // With several ports the first one is selected, the others stay in the list.
        if (choices.length > 0 && !choices.includes(settings.port))
            dispatch(actions.setSettings({ port: choices[0] }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deviceKey, settings.port]);

    // An nRF91 / nRF93 board that gets selected picks its AT command list. After that the list is
    // whatever the user chooses, until another such board is selected.
    // Another Nordic board (nRF52 / nRF53 / nRF54) gets the Radio test commands.
    const boardVersion = device?.devkit?.boardVersion;
    const boardFamily =
        familyFromBoard(boardVersion) ?? (boardVersion ? 'nrf5' : undefined);
    useEffect(() => {
        if (boardFamily)
            dispatch(actions.setOptions({ modemFamily: boardFamily }));
        // Only when a (different) device is selected.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [device?.serialNumber, boardFamily]);

    // Like the Serial Terminal app: the settings remembered for this device come back when it is
    // selected.
    const persisted = device?.persistedSerialPortOptions;
    useEffect(() => {
        if (!persisted) return;
        const next = normalizeSettings(
            { ...persisted } as Record<string, unknown>,
            settings
        );
        dispatch(actions.replaceSettings({ ...next, port: settings.port }));
        // Only when a different device is selected.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [device?.serialNumber]);

    // Terminal settings are remembered per device and serial port, too.
    const vcomIndex = device?.serialPorts?.findIndex(
        p => p.comName === settings.port
    );
    const wasConnected = useRef(false);
    useEffect(() => {
        if (
            connected &&
            !wasConnected.current &&
            device &&
            vcomIndex !== undefined &&
            vcomIndex >= 0
        ) {
            const saved = getPersistedTerminalSettings(device, vcomIndex);
            if (saved) {
                dispatch(
                    actions.setOptions({
                        // The mode (Shell by default) is not restored: only the user changes it.
                        echoOnShell: saved.echoOnShell,
                        clearOnSend: saved.clearOnSend,
                    })
                );
                if (saved.lineEnding in LINE_ENDINGS)
                    dispatch(
                        actions.setLineEnding(
                            saved.lineEnding as LineEndingName
                        )
                    );
            }
        }
        wasConnected.current = connected;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connected]);
    useEffect(() => {
        if (!connected || !device || vcomIndex === undefined || vcomIndex < 0)
            return;
        persistTerminalSettings(device, vcomIndex, {
            lineMode: !options.charMode,
            echoOnShell: options.echoOnShell,
            lineEnding,
            clearOnSend: options.clearOnSend,
        });
    }, [
        connected,
        device,
        vcomIndex,
        options.charMode,
        options.echoOnShell,
        options.clearOnSend,
        lineEnding,
    ]);

    // The J-Link probes that are plugged in: on a custom board the probe and the serial port are
    // often separate devices, and the serial port's device cannot reset anything.
    const [probes, setProbes] = useState<NrfutilDevice[]>([]);
    useEffect(() => {
        let cancelled = false;
        let task: { stop: () => void } | undefined;
        const found = new Map<number, NrfutilDevice>();
        const publish = () => setProbes([...found.values()]);
        NrfutilDeviceLib.list(
            { jlink: true },
            list => {
                found.clear();
                list.forEach(d => found.set(d.id, d));
                publish();
            },
            () => {},
            {
                onDeviceArrived: d => {
                    found.set(d.id, d);
                    publish();
                },
                onDeviceLeft: id => {
                    found.delete(id);
                    publish();
                },
            }
        )
            .then(t => {
                if (cancelled) t.stop();
                else task = t;
            })
            .catch(() => {});
        return () => {
            cancelled = true;
            task?.stop();
        };
    }, []);
    const probeItems = [
        { label: 'Auto', value: '' },
        ...probes.flatMap(p =>
            p.serialNumber
                ? [
                      {
                          label: `${p.serialNumber}${
                              p.devkit?.boardVersion
                                  ? ` (${p.devkit.boardVersion})`
                                  : ''
                          }`,
                          value: p.serialNumber,
                      },
                  ]
                : []
        ),
    ];
    const chosenProbe = probes.find(
        p => !!p.serialNumber && p.serialNumber === options.resetProbe
    );
    // Auto: the selected device when it has a J-Link, otherwise the only probe that is plugged in.
    const ownProbe = !!device?.traits?.jlink && !!device.serialNumber;
    const autoProbe = ownProbe
        ? undefined
        : probes.length === 1
        ? probes[0]
        : undefined;
    const probeForReset = chosenProbe ?? autoProbe;
    const canReset = ownProbe || !!probeForReset?.serialNumber;
    const locked = connected || connecting || choices.length === 0;
    const set = (changes: Partial<typeof settings>) =>
        dispatch(actions.setSettings(changes));

    const portItems = useMemo(
        () =>
            choices.length > 0
                ? choices.map(p => ({
                      label: truncateMiddle(p, 20, 8),
                      value: p,
                  }))
                : [{ label: 'Not connected', value: '' }],
        [choices]
    );
    // Shows what is really selected: a port that is not among the choices is not shown as selected.
    const portSelected = choices.includes(settings.port);
    const selectedPort = portItems.find(i => i.value === settings.port) ?? {
        label: choices.length > 0 ? 'Select a serial port' : 'Not connected',
        value: '',
    };

    const parityOptions =
        process.platform === 'win32'
            ? ['none', 'even', 'mark', 'odd', 'space']
            : ['none', 'even', 'odd'];
    const dataBitsItems = convertToDropDownItems([8, 7, 6, 5]);
    const stopBitsItems = convertToDropDownItems([1, 2]);
    const parityItems = convertToDropDownItems(parityOptions);
    const onOffItems = convertToDropDownItems(['on', 'off']);

    const flag = (label: string, key: 'rtscts' | 'xon' | 'xoff' | 'xany') => (
        <Dropdown
            label={label}
            onSelect={item => set({ [key]: toOnOff(item) })}
            items={onOffItems}
            selectedItem={getSelectedDropdownItem(onOffItems, settings[key])}
            disabled={locked}
        />
    );

    const listFilters = [{ name: 'Command list', extensions: ['yaml', 'yml'] }];
    const loadList = async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(
            getCurrentWindow(),
            {
                title: 'Load AT command list',
                properties: ['openFile'],
                filters: listFilters,
            }
        );
        if (!canceled && filePaths[0])
            dispatch(loadGroupFromFile(state.currentGroup, filePaths[0]));
    };
    const saveList = async () => {
        const { canceled, filePath } = await dialog.showSaveDialog(
            getCurrentWindow(),
            {
                title: 'Save AT command list',
                defaultPath: `atcmder_predefined_cmd_${
                    state.currentGroup + 1
                }.yaml`,
                filters: listFilters,
            }
        );
        if (!canceled && filePath) dispatch(saveGroupToFile(filePath));
    };

    const chooseAndStream = async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(
            getCurrentWindow(),
            { title: 'Select the file to send', properties: ['openFile'] }
        );
        if (!canceled && filePaths[0]) dispatch(streamFile(filePaths[0]));
    };

    const saveToFile = async () => {
        const d = new Date();
        const two = (n: number) => String(n).padStart(2, '0');
        const name = `atcmder-${two(d.getDate())}${two(
            d.getMonth() + 1
        )}${d.getFullYear()}_${two(d.getHours())}${two(d.getMinutes())}${two(
            d.getSeconds()
        )}.txt`;
        const { filePath, canceled } = await dialog.showSaveDialog(
            getCurrentWindow(),
            {
                title: 'Save terminal log',
                defaultPath: name,
                properties: ['createDirectory', 'showOverwriteConfirmation'],
            }
        );
        if (canceled || !filePath) return;
        try {
            fs.writeFileSync(filePath, stripAnsi(getRawBuffer()), 'utf8');
            dispatch(actions.setStatus(`Saved terminal output to ${filePath}`));
        } catch (e) {
            dispatch(
                actions.setStatus(`Could not save: ${(e as Error).message}`)
            );
        }
    };

    return (
        <SidePanel className="atcmder-side">
            <UpdateDialog />
            <ConflictingSettingsDialog
                isVisible={conflict}
                localSettings={toOpenOptions(settings)}
                onOverwrite={() => {
                    dispatch(actions.setConflict(false));
                    dispatch(connectSerial(true));
                }}
                onCancel={() => dispatch(actions.setConflict(false))}
                setSerialPortCallback={port => dispatch(adoptPort(port))}
            />
            <Group heading="Serial Port">
                <Dropdown
                    onSelect={({ value }) => set({ port: value })}
                    items={portItems}
                    defaultButtonLabel={selectedPort.label as string}
                    selectedItem={selectedPort}
                    disabled={locked}
                />
                <Button
                    size="lg"
                    variant="secondary"
                    className="tw-w-full"
                    disabled={connecting || (!connected && !portSelected)}
                    title={connected ? 'Disconnect' : 'Connect'}
                    onClick={() => dispatch(toggleConnection())}
                >
                    {connected
                        ? 'Disconnect from port'
                        : connecting
                        ? 'Connecting...'
                        : 'Connect to port'}
                </Button>
                {probes.length > 0 && (
                    <Dropdown
                        label="J-Link for reset"
                        items={probeItems}
                        selectedItem={
                            probeItems.find(
                                i => i.value === options.resetProbe
                            ) ?? probeItems[0]
                        }
                        onSelect={item =>
                            dispatch(
                                actions.setOptions({ resetProbe: item.value })
                            )
                        }
                    />
                )}
                <Button
                    variant="secondary"
                    className="tw-w-full"
                    disabled={!canReset || resetting}
                    title={
                        canReset
                            ? `Reset ${
                                  probeForReset?.serialNumber ??
                                  'the selected device'
                              } via J-Link`
                            : probes.length > 1
                            ? 'Choose a J-Link probe to reset with'
                            : 'Plug in a J-Link probe or select a device with J-Link'
                    }
                    onClick={() => dispatch(resetDevice(probeForReset))}
                >
                    {resetting ? 'Resetting...' : 'Reset device (J-Link)'}
                </Button>
                <div className="atcmder-status">{status}</div>
            </Group>

            <Group heading="Serial Settings" collapsible>
                <NumberInputWithDropdown
                    label="Baud Rate"
                    items={convertToNumberDropDownItems(BAUD_RATES)}
                    onChange={baud => set({ baudRate: Number(baud) })}
                    value={settings.baudRate}
                    range={{ min: 1, max: 1_000_000, step: 1 }}
                    disabled={locked}
                />
                <Dropdown
                    label="Data bits"
                    onSelect={item =>
                        set({
                            dataBits: toValue(['8', '7', '6', '5'], item)
                                ? (Number(item.value) as 5 | 6 | 7 | 8)
                                : undefined,
                        })
                    }
                    items={dataBitsItems}
                    selectedItem={getSelectedDropdownItem(
                        dataBitsItems,
                        settings.dataBits
                    )}
                    disabled={locked}
                />
                <Dropdown
                    label="Stop bits"
                    onSelect={item =>
                        set({
                            stopBits: toValue(['1', '2'], item)
                                ? (Number(item.value) as 1 | 2)
                                : undefined,
                        })
                    }
                    items={stopBitsItems}
                    selectedItem={getSelectedDropdownItem(
                        stopBitsItems,
                        settings.stopBits
                    )}
                    disabled={locked}
                />
                <Dropdown
                    label="Parity"
                    onSelect={item =>
                        set({
                            parity: toValue(parityOptions, item) as
                                | Parity
                                | undefined,
                        })
                    }
                    items={parityItems}
                    selectedItem={getSelectedDropdownItem(
                        parityItems,
                        settings.parity
                    )}
                    disabled={locked}
                />
                {flag('RTS/CTS', 'rtscts')}
                {flag('xOn', 'xon')}
                {flag('xOff', 'xoff')}
                {flag('xAny', 'xany')}
            </Group>

            <Group
                heading="Terminal"
                collapsible
                defaultCollapsed={false}
            >
                <StateSelector
                    items={MODES}
                    onSelect={i =>
                        dispatch(actions.setOptions({ charMode: i === 1 }))
                    }
                    selectedItem={MODES[options.charMode ? 1 : 0]}
                />
                <Toggle
                    isToggled={options.timestamp}
                    onToggle={v =>
                        dispatch(actions.setOptions({ timestamp: v }))
                    }
                    label="Show timestamp"
                    title="Start every line of the terminal output with the time it arrived"
                />
                {!options.charMode ? (
                    <>
                        <Toggle
                            isToggled={options.clearOnSend}
                            onToggle={v =>
                                dispatch(actions.setOptions({ clearOnSend: v }))
                            }
                            label="Clear on Send"
                        />
                        <Dropdown
                            label="Line Ending"
                            onSelect={item =>
                                dispatch(
                                    actions.setLineEnding(
                                        item.value as LineEndingName
                                    )
                                )
                            }
                            items={LINE_ENDING_ITEMS}
                            selectedItem={
                                LINE_ENDING_ITEMS.find(
                                    i => i.value === lineEnding
                                ) ?? LINE_ENDING_ITEMS[0]
                            }
                        />
                    </>
                ) : (
                    <Toggle
                        title="Toggle this option on if the device echoes back any data sent. If it doesn't, toggle this option off."
                        isToggled={options.echoOnShell}
                        onToggle={v =>
                            dispatch(actions.setOptions({ echoOnShell: v }))
                        }
                        label="Device controls echo"
                    />
                )}
                <Toggle
                    isToggled={options.autoScroll}
                    onToggle={v =>
                        dispatch(actions.setOptions({ autoScroll: v }))
                    }
                    label="Auto scroll"
                    title="Keep the terminal at the newest output while data arrives"
                />
                <Button
                    variant="secondary"
                    className="tw-w-full"
                    title="Jump to the end of the terminal"
                    onClick={() => {
                        dispatch(actions.setOptions({ autoScroll: true }));
                        scrollToBottom();
                    }}
                >
                    <svg
                        className="atcmder-btn-icon"
                        viewBox="0 0 16 16"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                    >
                        <path d="M4 2.5 8 6l4-3.5M4 7l4 3.5L12 7M3 14h10" />
                    </svg>
                    Scroll to bottom
                </Button>
                <Button
                    variant={hasText ? 'primary' : 'secondary'}
                    className={`tw-w-full${
                        hasText ? ' atcmder-clear-active' : ''
                    }`}
                    onClick={() => clearRaw()}
                >
                    Clear Terminal
                </Button>
                <Button
                    variant="secondary"
                    className="tw-w-full"
                    onClick={saveToFile}
                >
                    Save terminal log
                </Button>
                {state.streaming ? (
                    <Button
                        variant="danger"
                        className="tw-w-full"
                        onClick={() => stopStream()}
                    >
                        Stop streaming (
                        {Math.floor(
                            (state.streaming.sent / state.streaming.total) *
                                100
                        )}
                        %)
                    </Button>
                ) : (
                    <Button
                        variant="secondary"
                        className="tw-w-full"
                        disabled={!state.connected || state.sequenceRunning}
                        title="Send a file to the device as it is, up to its last byte"
                        onClick={chooseAndStream}
                    >
                        Stream File
                    </Button>
                )}
            </Group>

            <Group heading="AT Command List" collapsible>
                <NumberInput
                    label="Sequential time interval"
                    title="Wait after each command of the sequential send"
                    unit="ms"
                    showSlider
                    range={{ min: 0, max: 10000, step: 1 }}
                    value={options.sequenceIntervalMs}
                    onChange={v =>
                        dispatch(
                            actions.setOptions({
                                sequenceIntervalMs: Math.min(
                                    10000,
                                    Math.max(0, Math.round(v))
                                ),
                            })
                        )
                    }
                    disabled={state.sequenceRunning}
                />
                <Button
                    variant="secondary"
                    className="tw-w-full"
                    disabled={state.sequenceRunning}
                    title="Replace the slots with the AT commands of a .yaml file"
                    onClick={loadList}
                >
                    Load
                </Button>
                <Button
                    variant="secondary"
                    className="tw-w-full"
                    title="Save the AT commands in the slots to a .yaml file"
                    onClick={saveList}
                >
                    Save
                </Button>
            </Group>
        </SidePanel>
    );
};
