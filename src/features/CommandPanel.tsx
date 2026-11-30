/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dialog } from '@electron/remote';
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
interface SortState {
    from: number;
    target: number;
    dy: number;
    step: number;
    settling: boolean;
    /* The page button the pointer is over; holding it there turns the page. */
    nav?: 'prev' | 'next';
    /* Set once the drag has gone to another page: the slot is then shown as a floating copy. */
    carry?: {
        fromAbs: number;
        text: string;
        left: number;
        top: number;
        width: number;
        height: number;
        dropRow: number;
    };
}

const Row = ({
    row,
    compact,
    sort,
    onSortStart,
}: {
    row: number;
    compact: boolean;
    sort?: SortState;
    onSortStart?: (row: number, e: React.PointerEvent) => void;
}) => {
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

    // While a slot is dragged, it follows the pointer and the slots it passes slide out of the way.
    let shift = 0;
    if (sort && !sort.carry) {
        if (row === sort.from) shift = sort.dy;
        else if (row > sort.from && row <= sort.target) shift = -sort.step;
        else if (row < sort.from && row >= sort.target) shift = sort.step;
    }

    return (
        <div
            {...drop}
            style={sort ? { transform: `translateY(${shift}px)` } : undefined}
            className={`atcmder-cmd${
                sort?.carry?.fromAbs === i ? ' atcmder-lifted' : ''
            }${sort?.carry?.dropRow === row ? ' atcmder-drop' : ''}${
                sort && !sort.carry && row === sort.from
                    ? ` atcmder-dragging${
                          sort.settling ? ' atcmder-settling' : ''
                      }`
                    : ''
            }${
                item.title.disabled ? ' atcmder-disabled' : ''
            }${!compact && item.checked ? ' atcmder-checked' : ''}${
                targetSlot === i ? ' atcmder-target' : ''
            }${over ? ' atcmder-drop' : ''}`}
        >
            <span
                className="atcmder-cmd-no"
                onPointerDown={e => onSortStart?.(row, e)}
                title={
                    compact
                        ? 'Click to select this slot (the next AT command you pick goes here). Drag the number up or down to change the order.'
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

const DRAG_THRESHOLD = 4;
const SETTLE_MS = 150;
const FLIP_DELAY_MS = 500;
const NAV_ZONE_WIDTH = 32;
const FLIP_REPEAT_MS = 700;

export default ({ compact = false }: { compact?: boolean }) => {
    const dispatch = useAtcmderDispatch();
    const rowsEl = useRef<HTMLDivElement>(null);
    const [sort, setSort] = useState<SortState>();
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
    const live = useRef({ current, pages, perPage });
    live.current = { current, pages, perPage };

    const removePage = async () => {
        const first = current * perPage;
        const used = groups[currentGroup]
            .slice(first, first + perPage)
            .filter(i => i.title.text.trim()).length;
        if (used > 0) {
            const { response } = await dialog.showMessageBox({
                type: 'warning',
                buttons: ['Delete page', 'Cancel'],
                defaultId: 1,
                cancelId: 1,
                title: 'Delete page',
                message: `Delete page ${current + 1}?`,
                detail: `${used} command${
                    used === 1 ? '' : 's'
                } on the page will be removed. The slots behind it move up.`,
            });
            if (response !== 0) return;
        }
        dispatch(actions.removePage({ page: current, perPage }));
    };

    // Drag a slot by its number: it moves with the pointer, the others slide aside, and on release the
    // list is reordered. Holding it over the page buttons turns the page; the slot is then carried as a
    // floating copy and dropped on the row under the pointer.
    const onSortStart = (row: number, e: React.PointerEvent) => {
        const box = rowsEl.current;
        const handle = e.currentTarget as HTMLElement;
        if (e.button !== 0 || !box || sort || sequenceRunning) return;
        const rows = Array.from(box.children) as HTMLElement[];
        if (rows.length < 2) return;
        const step = rows[1].offsetTop - rows[0].offsetTop;
        const startY = e.clientY;
        const startRect = rows[row].getBoundingClientRect();
        const fromAbs = current * perPage + row;
        const text = groups[currentGroup][fromAbs]?.title.text ?? '';
        let state: SortState | undefined;
        let carrying = false;
        let nav: 'prev' | 'next' | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let x = e.clientX;
        let y = e.clientY;

        const stopTimer = () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
        };
        const update = () => {
            const raw = y - startY;
            if (!state && !carrying && Math.abs(raw) < DRAG_THRESHOLD) return;
            const hot = document
                .elementFromPoint(x, y)
                ?.closest('[data-sort-nav]')
                ?.getAttribute('data-sort-nav') as 'prev' | 'next' | null;
            if ((hot ?? undefined) !== nav) {
                nav = hot ?? undefined;
                stopTimer();
                // eslint-disable-next-line @typescript-eslint/no-use-before-define
                if (nav) timer = setTimeout(flip, FLIP_DELAY_MS);
            }
            if (carrying) {
                const kids = Array.from(box.children) as HTMLElement[];
                const first = kids[0].getBoundingClientRect();
                state = {
                    from: row,
                    target: row,
                    dy: 0,
                    step,
                    settling: false,
                    nav,
                    carry: {
                        fromAbs,
                        text,
                        left: startRect.left,
                        top: y - (startY - startRect.top),
                        width: startRect.width,
                        height: startRect.height,
                        dropRow: Math.max(
                            0,
                            Math.min(
                                kids.length - 1,
                                Math.floor((y - first.top) / step)
                            )
                        ),
                    },
                };
            } else {
                const dy = Math.max(
                    -row * step,
                    Math.min((rows.length - 1 - row) * step, raw)
                );
                const target = Math.max(
                    0,
                    Math.min(rows.length - 1, row + Math.round(dy / step))
                );
                state = { from: row, target, dy, step, settling: false, nav };
            }
            setSort(state);
        };
        const flip = () => {
            const { current: cur, pages: n } = live.current;
            const p = cur + (nav === 'next' ? 1 : -1);
            // Holding on the last page's next button adds a page (like + Page) and goes there.
            if (p < 0) return;
            carrying = true;
            live.current.current = p;
            live.current.pages = Math.max(n, p + 1);
            if (p >= n && !compact) dispatch(actions.addPage());
            else goto(p);
            update();
            timer = setTimeout(flip, FLIP_REPEAT_MS);
        };
        const move = (ev: PointerEvent) => {
            x = ev.clientX;
            y = ev.clientY;
            update();
        };
        const end = (ev: PointerEvent) => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            handle.releasePointerCapture(ev.pointerId);
            stopTimer();
            if (!state) return;
            // The click that follows a drag must not select the slot.
            const stop = (c: Event) => c.stopPropagation();
            handle.addEventListener('click', stop, { capture: true });
            setTimeout(
                () => handle.removeEventListener('click', stop, true),
                0
            );
            const done = state;
            const cancelled = ev.type === 'pointercancel';
            if (done.carry) {
                // Dropped on a row of the page that is shown now; anywhere else cancels.
                const r = box.getBoundingClientRect();
                const inside =
                    ev.clientX >= r.left - 8 &&
                    ev.clientX <= r.right + 8 &&
                    ev.clientY >= r.top &&
                    ev.clientY <= r.bottom;
                if (!cancelled && inside)
                    dispatch(
                        actions.moveSlot({
                            from: done.carry.fromAbs,
                            to:
                                live.current.current * perPage +
                                done.carry.dropRow,
                        })
                    );
                setSort(undefined);
                return;
            }
            const base = current * perPage;
            const target = cancelled ? done.from : done.target;
            setSort({
                ...done,
                target,
                dy: (target - done.from) * step,
                settling: true,
                nav: undefined,
            });
            setTimeout(() => {
                if (target !== done.from)
                    dispatch(
                        actions.moveSlot({
                            from: base + done.from,
                            to: base + target,
                        })
                    );
                setSort(undefined);
            }, SETTLE_MS);
        };
        handle.setPointerCapture(e.pointerId);
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    };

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

            <div
                ref={rowsEl}
                className={`atcmder-rows${sort ? ' atcmder-sorting' : ''}`}
            >
                {Array.from({ length: perPage }, (_, r) => (
                    // Rows are positional: the key keeps one input per row across pages.
                    <Row
                        // eslint-disable-next-line react/no-array-index-key
                        key={r}
                        row={r}
                        compact={compact}
                        sort={sort}
                        onSortStart={onSortStart}
                    />
                ))}
            </div>

            <div className="atcmder-toolbar">
                <span
                    data-sort-nav="prev"
                    className={sort?.nav === 'prev' ? 'atcmder-nav-hot' : ''}
                >
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={current === 0}
                        onClick={() => goto(current - 1)}
                    >
                        ‹
                    </Button>
                </span>
                <span>
                    Page {current + 1} / {pages}
                </span>
                <span
                    data-sort-nav="next"
                    className={sort?.nav === 'next' ? 'atcmder-nav-hot' : ''}
                >
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={current >= pages - 1}
                        onClick={() => goto(current + 1)}
                    >
                        ›
                    </Button>
                </span>
                <Button
                    variant="secondary"
                    size="sm"
                    title={`Add a page of ${perPage} slots`}
                    onClick={() =>
                        compact ? goto(pages) : dispatch(actions.addPage())
                    }
                >
                    +
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={pages <= 1 || sequenceRunning}
                    title="Delete this page; the slots behind it move up"
                    onClick={removePage}
                >
                    −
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
            {sort &&
                rowsEl.current &&
                createPortal(
                    <>
                        {[
                            ...(current > 0 ? (['prev'] as const) : []),
                            'next' as const,
                        ].map(dir => {
                            const r = rowsEl.current!.getBoundingClientRect();
                            return (
                                <div
                                    key={dir}
                                    data-sort-nav={dir}
                                    title={
                                        dir === 'prev'
                                            ? 'Hold here to go to the previous page'
                                            : 'Hold here to go to the next page (a new page is added after the last one)'
                                    }
                                    className={`atcmder-nav-zone${
                                        sort.nav === dir
                                            ? ' atcmder-nav-hot'
                                            : ''
                                    }`}
                                    style={{
                                        left:
                                            dir === 'prev'
                                                ? r.left
                                                : r.right - NAV_ZONE_WIDTH,
                                        top: r.top,
                                        height: r.height,
                                        width: NAV_ZONE_WIDTH,
                                    }}
                                >
                                    {dir === 'prev' ? '‹' : '›'}
                                </div>
                            );
                        })}
                    </>,
                    document.body
                )}
            {sort?.carry &&
                createPortal(
                    <div
                        className="atcmder-ghost"
                        style={{
                            left: sort.carry.left,
                            top: sort.carry.top,
                            width: sort.carry.width,
                            height: sort.carry.height,
                        }}
                    >
                        <span className="atcmder-cmd-no">
                            {sort.carry.fromAbs + 1}
                        </span>
                        <span className="atcmder-mono">{sort.carry.text}</span>
                    </div>,
                    document.body
                )}
        </div>
    );
};
