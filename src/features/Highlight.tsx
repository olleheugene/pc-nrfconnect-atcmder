/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React from 'react';

import { HIGHLIGHT_COLORS } from '../core/highlightColors';
import { actions } from './atcmderSlice';
import { useAtcmder, useAtcmderDispatch } from './hooks';

/* Texts to highlight in the terminal: slots like the AT command slots, click a number to switch one off. */
export default () => {
    const dispatch = useAtcmderDispatch();
    const { highlights } = useAtcmder();
    const change = (
        index: number,
        changes: Parameters<typeof actions.setHighlight>[0]['changes']
    ) => dispatch(actions.setHighlight({ index, changes }));

    return (
        <div className="atcmder-view atcmder-at-view atcmder-highlight-view">
            <div className="atcmder-commands-wrap atcmder-slots">
                <div className="atcmder-commands">
                    <div className="atcmder-toolbar">
                        <strong>Highlight texts</strong>
                    </div>
                    <div className="atcmder-rows">
                        {highlights.map((h, i) => (
                            <div
                                // eslint-disable-next-line react/no-array-index-key
                                key={i}
                                className={`atcmder-cmd${
                                    h.enabled && h.text
                                        ? ' atcmder-checked'
                                        : ''
                                }`}
                            >
                                <span
                                    className="atcmder-cmd-no"
                                    style={{
                                        background:
                                            HIGHLIGHT_COLORS[
                                                i % HIGHLIGHT_COLORS.length
                                            ],
                                        color: '#fff',
                                        opacity: h.enabled ? 1 : 0.35,
                                    }}
                                    title="Click the number to switch this highlight on / off"
                                    onClick={() =>
                                        change(i, { enabled: !h.enabled })
                                    }
                                >
                                    {i + 1}
                                </span>
                                <input
                                    className="form-control form-control-sm atcmder-mono"
                                    placeholder="Text to highlight"
                                    spellCheck={false}
                                    value={h.text}
                                    disabled={!h.enabled}
                                    onChange={e =>
                                        change(i, { text: e.target.value })
                                    }
                                />
                                {h.text && (
                                    <button
                                        type="button"
                                        className="atcmder-icon-btn"
                                        title="Clear this slot"
                                        onClick={() => change(i, { text: '' })}
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
            <div className="atcmder-terminal">
                <div className="atcmder-toolbar">
                    <strong>Highlight</strong>
                </div>
                <div className="atcmder-note">
                    Lines in the terminal that contain one of the texts on the
                    left are highlighted (case-insensitive). Click a slot number
                    to switch that text off without deleting it. Lines that are
                    already in the terminal are highlighted as soon as you edit
                    a text.
                </div>
            </div>
        </div>
    );
};
