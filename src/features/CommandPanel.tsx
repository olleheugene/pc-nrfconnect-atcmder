/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { AT_COMMANDS } from '../core/atCatalog';
import { AT_SLOTS, PAGE_SIZE } from '../core/commandList';
import { caretAfterFormat, formatHexInput } from '../core/hex';
import {
    actions,
    runSequence,
    sendItem,
    stopSequence,
    toggleHexMode,
} from './atcmderSlice';
import { AT_DRAG_TYPE } from './dragType';
import { useAtcmder, useAtcmderDispatch } from './hooks';

/* `compact` is the slot view of the AT COMMANDS tab: just the checkbox and the command text. */
const Row = ({ row, compact }: { row: number; compact: boolean }) => {
    const dispatch = useAtcmderDispatch();
    const {
        groups,
        currentGroup,
        page,
        atPage,
        connected,
        sequenceRunning,
        targetSlot,
        customCommands,
    } = useAtcmder();
    const i = compact ? atPage * AT_SLOTS + row : page * PAGE_SIZE + row;
    const item = groups[currentGroup][i];
    const input = useRef<HTMLInputElement>(null);
    const caret = useRef<number>();
    const textOnFocus = useRef('');

    useLayoutEffect(() => {
        if (caret.current !== undefined && input.current) {
            input.current.setSelectionRange(caret.current, caret.current);
            caret.current = undefined;
        }
    });

    const change = (
        changes: Parameters<typeof actions.updateItem>[0]['changes']
    ) => dispatch(actions.updateItem({ index: i, changes }));

    const onText = (e: React.ChangeEvent<HTMLInputElement>) => {
        let { value } = e.target;
        if (item?.hexmode) {
            const before = formatHexInput(
                value.slice(0, e.target.selectionStart ?? value.length)
            ).replace(/ /g, '').length;
            value = formatHexInput(value);
            caret.current = caretAfterFormat(
                before,
                value.replace(/ /g, '').length
            );
        }
        change({ title: { ...item.title, text: value } });
    };

    const [over, setOver] = useState(false);
    // In the AT COMMANDS tab a command dragged from the list can be dropped on any slot.
    const drop = compact
        ? {
              onDragOver: (e: React.DragEvent) => {
                  if (!e.dataTransfer.types.includes(AT_DRAG_TYPE)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  setOver(true);
              },
              onDragLeave: () => setOver(false),
              onDrop: (e: React.DragEvent) => {
                  setOver(false);
                  const raw = e.dataTransfer.getData(AT_DRAG_TYPE);
                  if (!raw) return;
                  e.preventDefault();
                  try {
                      dispatch(
                          actions.placeCommand({ ...JSON.parse(raw), slot: i })
                      );
                  } catch {
                      // not one of ours
                  }
              },
          }
        : {};

    // The slot view can show more rows than the list has until its page is created.
    if (!item) return null;

    return (
        <div
            {...drop}
            className={`atcmder-cmd${
                item.title.disabled ? ' atcmder-disabled' : ''
            }${!compact && item.checked ? ' atcmder-checked' : ''}${
                targetSlot === i ? ' atcmder-target' : ''
            }${over ? ' atcmder-drop' : ''}`}
        >
            <span
                className="atcmder-cmd-no"
                title={
                    compact
                        ? 'Select this slot: the next AT command you pick goes here'
                        : 'Click the number to include / exclude this slot in the sequential send'
                }
                onClick={() =>
                    compact
                        ? dispatch(
                              actions.setTargetSlot(
                                  targetSlot === i ? undefined : i
                              )
                          )
                        : change({ checked: !item.checked })
                }
            >
                {i + 1}
            </span>
            <input
                ref={input}
                onFocus={() => {
                    textOnFocus.current = item.title.text;
                    dispatch(actions.setTargetSlot(i));
                }}
                onBlur={() => {
                    // AT COMMANDS tab: a slot that was edited is kept as a custom AT command.
                    const text = item.title.text.trim();
                    if (
                        !compact ||
                        !text ||
                        item.hexmode ||
                        text === textOnFocus.current.trim() ||
                        customCommands.some(c => c.text === text) ||
                        AT_COMMANDS.some(c => c.text === text)
                    )
                        return;
                    dispatch(
                        actions.addCustomCommands([{ text, description: '' }])
                    );
                }}
                className="form-control form-control-sm atcmder-mono"
                placeholder={
                    item.hexmode ? 'XX XX XX ... (0x prefix supported)' : ''
                }
                value={item.title.text}
                disabled={item.title.disabled}
                onChange={onText}
                onKeyDown={e =>
                    !compact && e.key === 'Enter' && dispatch(sendItem(row))
                }
            />
            {compact && item.title.text && (
                <button
                    type="button"
                    className="atcmder-icon-btn"
                    title="Clear this slot"
                    onClick={() =>
                        change({ title: { ...item.title, text: '' } })
                    }
                >
                    ✕
                </button>
            )}
            {!compact && (
                <>
                    <button
                        type="button"
                        className={`atcmder-mode${
                            item.hexmode ? ' atcmder-mode-hex' : ''
                        }`}
                        title="Toggle HEX / ASCII"
                        onClick={() => dispatch(toggleHexMode(row))}
                    >
                        {item.hexmode ? 'HEX' : 'ASCII'}
                    </button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={
                            !connected ||
                            sequenceRunning ||
                            !item.title.text ||
                            item.title.disabled
                        }
                        title="Send"
                        onClick={() => dispatch(sendItem(row))}
                    >
                        Send
                    </Button>
                </>
            )}
        </div>
    );
};

export default ({ compact = false }: { compact?: boolean }) => {
    const dispatch = useAtcmderDispatch();
    const {
        groups,
        currentGroup,
        page,
        atPage,
        connected,
        sequenceRunning,
        sequenceStep,
    } = useAtcmder();
    const perPage = compact ? AT_SLOTS : PAGE_SIZE;
    const pages = Math.ceil(groups[currentGroup].length / perPage);
    const current = compact ? atPage : page;
    const goto = (p: number) =>
        dispatch(compact ? actions.setAtPage(p) : actions.setPage(p));

    // Makes sure the entries behind the slots exist (the list is stored in pages of 10).
    useEffect(() => {
        if (compact) dispatch(actions.setAtPage(atPage));
    }, [compact, atPage, currentGroup, dispatch]);

    return (
        <div className="atcmder-commands">
            <div className="atcmder-toolbar">
                {compact && <strong>AT command slots</strong>}
                <div className="atcmder-spacer" />
            </div>

            <div className="atcmder-rows">
                {Array.from({ length: perPage }, (_, r) => (
                    // Rows are positional: the key keeps one input per row across pages.
                    // eslint-disable-next-line react/no-array-index-key
                    <Row key={r} row={r} compact={compact} />
                ))}
            </div>

            <div className="atcmder-toolbar">
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={current === 0}
                    onClick={() => goto(current - 1)}
                >
                    ‹
                </Button>
                <span>
                    Page {current + 1} / {pages}
                </span>
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={current >= pages - 1}
                    onClick={() => goto(current + 1)}
                >
                    ›
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    title={`Add a page of ${perPage} slots`}
                    onClick={() =>
                        compact ? goto(pages) : dispatch(actions.addPage())
                    }
                >
                    + Page
                </Button>
                <div className="atcmder-spacer" />
                {compact ? null : sequenceRunning ? (
                    <Button
                        variant="danger"
                        size="sm"
                        onClick={() => stopSequence()}
                    >
                        Stop{' '}
                        {sequenceStep
                            ? `(${sequenceStep.current}/${sequenceStep.total})`
                            : ''}
                    </Button>
                ) : (
                    <Button
                        variant="primary"
                        size="sm"
                        disabled={!connected}
                        title="Sequential Send: send the checked slots in order (click a slot number to include / exclude it)"
                        onClick={() => dispatch(runSequence())}
                    >
                        Sequential
                    </Button>
                )}
            </div>
        </div>
    );
};
