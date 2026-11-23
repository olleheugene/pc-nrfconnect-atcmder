/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { dialog } from '@electron/remote';
import { Button, Toggle } from '@nordicsemiconductor/pc-nrfconnect-shared';
import fs from 'fs';

import { stripAnsi } from '../core/ansi';
import { clearTerminal, useLog } from '../core/terminalStore';

/* Diagram view: like the sequence chart of the nRF Connect RF PHY Test Mode app. */
const WIDTH = 760;
const HOST_X = 110;
const DEVICE_X = WIDTH - 110;
const TOP = 34;
const ROW_HEIGHT = 40;
const BORDER_COLOR = '#b0bec5';
const TEXT_COLOR = '#455a64';
const TX_COLOR = '#00a9ce';
const RX_COLOR = '#0033a0';
const MUTED_COLOR = '#607d8b';
const MAX_CHARS = 56;
const VIEW_KEY = 'atcmder.chartView.v1';

const loadDiagram = () => {
    try {
        return localStorage.getItem(VIEW_KEY) === 'diagram';
    } catch {
        return false;
    }
};

/* "HH:MM:SS.mmm" -> milliseconds since midnight. */
const ms = (t: string) => {
    const [h, m, s] = t.split(':');
    return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000;
};

export default () => {
    const log = useLog();
    const chart = useRef<HTMLDivElement>(null);
    // True while the scrollbar is at the bottom: new entries then keep the view at the bottom.
    const pinned = useRef(true);
    const [diagram, setDiagram] = useState(loadDiagram);
    const changeView = (v: boolean) => {
        setDiagram(v);
        try {
            localStorage.setItem(VIEW_KEY, v ? 'diagram' : 'table');
        } catch {
            // best effort
        }
    };
    const height = TOP + Math.max(log.length, 6) * ROW_HEIGHT + 10;

    useLayoutEffect(() => {
        const el = chart.current;
        if (el && pinned.current) el.scrollTop = el.scrollHeight;
    }, [log, diagram]);

    const exportText = async () => {
        const { canceled, filePath } = await dialog.showSaveDialog({
            defaultPath: 'atcmder-sequence.txt',
            filters: [{ name: 'Text', extensions: ['txt'] }],
        });
        if (canceled || !filePath) return;
        fs.writeFileSync(
            filePath,
            log
                .map(
                    e =>
                        `${e.time}  ${
                            e.direction === 'TX'
                                ? 'HOST -> DEVICE'
                                : 'DEVICE -> HOST'
                        }  ${stripAnsi(e.text)}`
                )
                .join('\n'),
            'utf8'
        );
    };

    return (
        <div className="atcmder-terminal">
            <div className="atcmder-toolbar">
                <strong>Sequence chart</strong>
                <div className="atcmder-spacer" />
                <Toggle
                    label="Diagram"
                    isToggled={diagram}
                    onToggle={changeView}
                />
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => clearTerminal()}
                >
                    Clear
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={log.length === 0}
                    onClick={exportText}
                >
                    Export...
                </Button>
            </div>
            <div
                className="atcmder-chart"
                ref={chart}
                onScroll={e => {
                    const el = e.currentTarget;
                    pinned.current =
                        el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                }}
            >
                {diagram ? (
                    <svg
                        viewBox={`0 0 ${WIDTH} ${height}`}
                        className="atcmder-diagram"
                        role="img"
                        aria-label="AT sequence chart"
                        fontFamily="Roboto, sans-serif"
                    >
                        <defs>
                            {[
                                ['tx', TX_COLOR],
                                ['rx', RX_COLOR],
                            ].map(([id, color]) => (
                                <marker
                                    key={id}
                                    id={`atcmder-arrow-${id}`}
                                    viewBox="0 0 10 10"
                                    refX="9"
                                    refY="5"
                                    markerWidth="9"
                                    markerHeight="9"
                                    orient="auto"
                                >
                                    <path d="M0 0 L10 5 L0 10 z" fill={color} />
                                </marker>
                            ))}
                        </defs>
                        {[
                            [HOST_X, 'Host (PC)'],
                            [DEVICE_X, 'Device'],
                        ].map(([x, name]) => (
                            <g key={name}>
                                <text
                                    x={x}
                                    y={18}
                                    textAnchor="middle"
                                    fontSize={13}
                                    fontWeight={700}
                                    fill={TEXT_COLOR}
                                >
                                    {name}
                                </text>
                                <line
                                    x1={x}
                                    x2={x}
                                    y1={26}
                                    y2={height}
                                    stroke={TEXT_COLOR}
                                    strokeWidth={2}
                                />
                            </g>
                        ))}
                        {log.map((e, i) => {
                            const isTx = e.direction === 'TX';
                            const y = TOP + i * ROW_HEIGHT + 24;
                            const color = isTx ? TX_COLOR : RX_COLOR;
                            const text = stripAnsi(e.text).trim();
                            return (
                                <g key={e.id}>
                                    <text
                                        x={4}
                                        y={y + 3}
                                        fontSize={10}
                                        fill={MUTED_COLOR}
                                    >
                                        {e.time}
                                    </text>
                                    <text
                                        x={DEVICE_X + 8}
                                        y={y + 3}
                                        fontSize={10}
                                        fill={MUTED_COLOR}
                                    >
                                        {e.time}
                                    </text>
                                    <line
                                        x1={isTx ? HOST_X : DEVICE_X}
                                        x2={isTx ? DEVICE_X : HOST_X}
                                        y1={y}
                                        y2={y}
                                        stroke={color}
                                        strokeWidth={1.5}
                                        markerEnd={`url(#atcmder-arrow-${
                                            isTx ? 'tx' : 'rx'
                                        })`}
                                    />
                                    <text
                                        x={(HOST_X + DEVICE_X) / 2}
                                        y={y - 7}
                                        textAnchor="middle"
                                        fontSize={12}
                                        fill={color}
                                    >
                                        <title>{text}</title>
                                        {text.length > MAX_CHARS
                                            ? `${text.slice(0, MAX_CHARS)}…`
                                            : text}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>
                ) : (
                    <>
                        <div className="atcmder-chart-head">
                            <span>Time</span>
                            <span>HOST</span>
                            <span>DEVICE</span>
                        </div>
                        {log.map((e, i) => {
                            const delta =
                                i > 0 ? ms(e.time) - ms(log[i - 1].time) : 0;
                            return (
                                <div
                                    key={e.id}
                                    className={`atcmder-chart-row atcmder-chart-${e.direction.toLowerCase()}`}
                                >
                                    <span
                                        className="atcmder-time"
                                        title={`+${delta} ms`}
                                    >
                                        {e.time}
                                        {i > 0 && <small> +{delta}ms</small>}
                                    </span>
                                    <span className="atcmder-chart-lane">
                                        {e.direction === 'TX'
                                            ? `${stripAnsi(e.text)} →`
                                            : ''}
                                    </span>
                                    <span className="atcmder-chart-lane">
                                        {e.direction === 'RX'
                                            ? `← ${stripAnsi(e.text)}`
                                            : ''}
                                    </span>
                                </div>
                            );
                        })}
                    </>
                )}
            </div>
        </div>
    );
};
