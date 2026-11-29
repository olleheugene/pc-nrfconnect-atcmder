/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * ATCMDer - serial terminal with predefined and sequential AT commands
 */
import React, { useEffect, useRef, useState } from 'react';
import {
    App,
    DeviceSelector,
    render,
} from '@nordicsemiconductor/pc-nrfconnect-shared';

import SidePanel from './app/SidePanel';
import { disconnectSerial, reducer } from './features/atcmderSlice';
import AtCatalog from './features/AtCatalog';
import CommandPanel from './features/CommandPanel';
import { refreshDocsCatalog } from './core/docsCatalog';
import Highlight from './features/Highlight';
import Dfu from './features/Dfu';
import Help from './features/Help';
import { useAtcmder, useAtcmderDispatch } from './features/hooks';
import SequenceChart from './features/SequenceChart';
import Terminal from './features/Terminal';

import './app/index.scss';

/* nRF Connect's own device selector; deselecting the device closes its port. */
const DeviceSelect = () => {
    const dispatch = useAtcmderDispatch();
    return (
        <DeviceSelector
            deviceListing={{ serialPorts: true }}
            onDeviceDeselected={() => dispatch(disconnectSerial())}
        />
    );
};

const SPLIT_KEY = 'atcmder.split.v1';
const MIN_COMMANDS = 320;
const MIN_TERMINAL = 280;

const loadSplit = (): { width: number; collapsed: boolean } => {
    try {
        const saved = JSON.parse(localStorage.getItem(SPLIT_KEY) ?? 'null');
        if (saved)
            return {
                width: Number(saved.width) || 520,
                collapsed: !!saved.collapsed,
            };
    } catch {
        // storage unavailable - use the defaults
    }
    return { width: 520, collapsed: false };
};

/*
 * Command list and terminal share the pane like the Python app's QSplitter: drag the divider to
 * resize, click its arrow to collapse the command list.
 */
const TerminalPane = () => {
    const [split, setSplit] = useState(loadSplit);
    const view = useRef<HTMLDivElement>(null);

    useEffect(() => {
        try {
            localStorage.setItem(SPLIT_KEY, JSON.stringify(split));
        } catch {
            // best effort
        }
    }, [split]);

    const startDrag = (e: React.MouseEvent) => {
        e.preventDefault();
        const box = view.current;
        if (!box) return;
        const left = box.getBoundingClientRect().left;
        const onMove = (ev: MouseEvent) => {
            const max = Math.max(MIN_COMMANDS, box.clientWidth - MIN_TERMINAL);
            const width = Math.min(
                max,
                Math.max(MIN_COMMANDS, ev.clientX - left)
            );
            setSplit({ width, collapsed: false });
        };
        const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            document.body.classList.remove('atcmder-resizing');
        };
        document.body.classList.add('atcmder-resizing');
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    };

    return (
        <div className="atcmder-view" ref={view}>
            {!split.collapsed && (
                <div
                    className="atcmder-commands-wrap"
                    style={{ width: split.width }}
                >
                    <CommandPanel />
                </div>
            )}
            <div
                className="atcmder-divider"
                role="separator"
                aria-orientation="vertical"
                title="Drag to resize"
                onMouseDown={startDrag}
            >
                <button
                    type="button"
                    className="atcmder-collapse"
                    title={
                        split.collapsed
                            ? 'Show command list'
                            : 'Hide command list'
                    }
                    onMouseDown={e => e.stopPropagation()}
                    onClick={() =>
                        setSplit(s => ({ ...s, collapsed: !s.collapsed }))
                    }
                >
                    {split.collapsed ? '›' : '‹'}
                </button>
            </div>
            <Terminal />
        </div>
    );
};

// Reads the latest AT command list from the technical documentation (the cached list is used offline).
refreshDocsCatalog();

render(
    <App
        appReducer={reducer}
        deviceSelect={<DeviceSelect />}
        sidePanel={<SidePanel />}
        panes={[
            { name: 'TERMINAL', Main: TerminalPane },
            { name: 'AT COMMANDS', Main: AtCatalog },
            { name: 'HIGHLIGHT', Main: Highlight },
            { name: 'SEQUENCE CHART', Main: SequenceChart },
            { name: 'DFU', Main: Dfu },
            { name: 'HELP', Main: Help },
        ]}
    />
);
