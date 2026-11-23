/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { dialog } from '@electron/remote';
import fs from 'fs';
import yaml from 'js-yaml';
import path from 'path';
import {
    Button,
    deviceInfo,
    openUrl,
    selectedDevice,
} from '@nordicsemiconductor/pc-nrfconnect-shared';

import {
    AtEntry,
    CATEGORIES,
    commandsFor,
    FAMILY_LABEL,
    familyFromBoard,
    parseCustomCommands,
    type FamilySetting,
    type ModemFamily,
    REFERENCE_URL,
} from '../core/atCatalog';
import {
    FAMILIES,
    type FamilyDocs,
    getDocsState,
    refreshDocsCatalog,
    subscribeDocs,
} from '../core/docsCatalog';
import { actions, type CustomCommand } from './atcmderSlice';
import { AT_DRAG_TYPE } from './dragType';
import CommandPanel from './CommandPanel';
import { useAtcmder, useAtcmderDispatch } from './hooks';

type Row = AtEntry & { customId?: string };

const toCommand = (c: AtEntry) => ({ text: c.text, time: c.wait });
const fromCustom = (c: CustomCommand): Row => ({
    text: c.text,
    description: c.description || 'Custom command',
    category: c.group || 'Custom',
    customId: c.id,
});

export default () => {
    const dispatch = useAtcmderDispatch();
    const { options, targetSlot, customCommands } = useAtcmder();
    // Custom command being added (no id) or edited.
    const [draft, setDraft] = useState<{
        id?: string;
        text: string;
        description: string;
        group: string;
    }>();
    const device = useSelector(selectedDevice);
    const [chosen, setCategory] = useState<string>('All');
    const [search, setSearch] = useState('');

    const detected = familyFromBoard(device?.devkit?.boardVersion);
    const choice = options.modemFamily;
    // A Nordic board that is not an nRF91 / nRF93 is an nRF5x Series board (Radio test commands);
    // without a recognised board, show the newer nRF91x1 list.
    const family: ModemFamily =
        choice === 'auto'
            ? detected ?? (device?.devkit?.boardVersion ? 'nrf5' : 'nrf91x1')
            : choice;

    const [docs, setDocs] = useState(getDocsState);
    useEffect(() => {
        setDocs(getDocsState());
        return subscribeDocs(() => setDocs(getDocsState()));
    }, []);
    const familyDocs: FamilyDocs =
        family === 'nrf5' ? { entries: [], state: 'idle' } : docs[family];

    // Groups of the commands from the documentation (the sections of the references).
    const docGroups = useMemo(
        () => [
            ...new Set(
                familyDocs.entries
                    .map(c => c.category)
                    .filter(g => !(CATEGORIES as readonly string[]).includes(g))
            ),
        ],
        [familyDocs.entries]
    );
    // Names a custom group cannot have: All, the built-in groups and the sections of the references.
    const reserved = useMemo(
        () =>
            new Set(
                [
                    'All',
                    ...CATEGORIES,
                    ...FAMILIES.flatMap(f =>
                        docs[f].entries.map(c => c.category)
                    ),
                ].map(n => n.toLowerCase())
            ),
        [docs]
    );
    const isReserved = (name: string) =>
        reserved.has(name.trim().toLowerCase());

    // Custom groups are created with the commands that are in them.
    const customGroups = useMemo(
        () => [
            ...new Set(
                customCommands
                    // Without a group the command is in the default group, Custom.
                    .map(c => c.group || 'Custom')
                    .filter(g => !reserved.has(g.toLowerCase()))
            ),
        ],
        [customCommands, reserved]
    );
    const groupError =
        draft && isReserved(draft.group)
            ? 'This group name is reserved: enter a new group name'
            : undefined;

    const all = useMemo<Row[]>(() => {
        const builtIn = commandsFor(family);
        const known = new Set(builtIn.map(c => c.text));
        return [
            ...builtIn,
            ...familyDocs.entries.filter(c => !known.has(c.text)),
            ...customCommands.map(fromCustom),
        ];
    }, [family, familyDocs.entries, customCommands]);

    const docsStatus =
        familyDocs.state === 'checking'
            ? 'Checking the technical documentation for the latest AT command list...'
            : familyDocs.state === 'online'
            ? `Tech docs list checked ${familyDocs.date} (${familyDocs.entries.length} commands)`
            : familyDocs.date
            ? `${
                  familyDocs.state === 'offline' ? 'Offline: using' : 'Using'
              } the tech docs list saved ${familyDocs.date} (${
                  familyDocs.entries.length
              } commands)`
            : familyDocs.state === 'offline'
            ? 'Offline: using the built-in list only'
            : '';
    // Number of commands in every group.
    const counts = useMemo(() => {
        const n: Record<string, number> = { All: all.length };
        all.forEach(c => {
            n[c.category] = (n[c.category] ?? 0) + 1;
        });
        return n;
    }, [all]);

    // The groups with commands in them: the built-in ones, then the sections of the documentation,
    // then the custom ones. A group that has become empty falls back to All.
    const groups = [...CATEGORIES, ...docGroups, ...customGroups].filter(
        g => counts[g]
    );
    const category = groups.includes(chosen) ? chosen : 'All';

    const shown = useMemo(() => {
        // Every word has to be in the command or in its description, in any order.
        const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return all.filter(c => {
            const haystack = `${c.text} ${c.description}`.toLowerCase();
            return (
                (category === 'All' || c.category === category) &&
                words.every(w => haystack.includes(w))
            );
        });
    }, [all, category, search]);

    // Not an nRF91 / nRF93 Series board (or none selected): start on the Custom commands.
    // An nRF5x Series board starts on the Radio test commands.
    const followingUnknown = choice === 'auto' && !detected;
    useEffect(() => {
        if (followingUnknown)
            setCategory(family === 'nrf5' ? 'Radio test' : 'Custom');
    }, [followingUnknown, family, device?.id]);

    const deviceText = device
        ? `${
              deviceInfo(device).name ??
              device.devkit?.boardVersion ??
              'Selected device'
          }`
        : 'No device selected';

    const loadCustomFile = async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog({
            title: 'Load custom AT commands',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Command list',
                    extensions: ['yaml', 'yml', 'json', 'txt'],
                },
                { name: 'All files', extensions: ['*'] },
            ],
        });
        if (canceled || !filePaths[0]) return;
        try {
            const file = filePaths[0];
            const loaded = parseCustomCommands(
                fs.readFileSync(file, 'utf8'),
                path.basename(file)
            );
            // Built-in group names cannot be used: those commands go to the default group.
            const usable = loaded.map(c => ({
                ...c,
                group: c.group && !isReserved(c.group) ? c.group : undefined,
            }));
            const fresh = usable.filter(
                (c, i) =>
                    !customCommands.some(x => x.text === c.text) &&
                    usable.findIndex(x => x.text === c.text) === i
            );
            dispatch(actions.addCustomCommands(fresh));
            setCategory('Custom');
            await dialog.showMessageBox({
                type: 'info',
                title: 'Load custom AT commands',
                message: `Added ${fresh.length} custom command${
                    fresh.length === 1 ? '' : 's'
                }`,
                detail:
                    loaded.length === fresh.length
                        ? undefined
                        : `${
                              loaded.length - fresh.length
                          } already in the list were skipped.`,
            });
        } catch (err) {
            dialog.showErrorBox(
                'Load custom AT commands',
                (err as Error).message
            );
        }
    };

    const saveCustomFile = async () => {
        const { canceled, filePath } = await dialog.showSaveDialog({
            title: 'Save custom AT commands',
            defaultPath: 'custom_commands.yaml',
            filters: [{ name: 'Command list', extensions: ['yaml', 'yml'] }],
        });
        if (canceled || !filePath) return;
        try {
            fs.writeFileSync(
                filePath,
                yaml.dump(
                    customCommands.map(c => ({
                        text: c.text,
                        ...(c.description && { description: c.description }),
                        ...(c.group && { group: c.group }),
                    }))
                ),
                'utf8'
            );
        } catch (err) {
            dialog.showErrorBox(
                'Save custom AT commands',
                (err as Error).message
            );
        }
    };

    const clearSlots = async () => {
        const { response } = await dialog.showMessageBox({
            type: 'warning',
            buttons: ['Clear slots', 'Cancel'],
            defaultId: 1,
            cancelId: 1,
            title: 'Clear slots',
            message: 'Empty all the slots?',
            detail: 'The commands in the slots are removed. Save them first if you want to keep them.',
        });
        if (response === 0) dispatch(actions.loadCommands([]));
    };

    const loadCategory = async () => {
        const { response } = await dialog.showMessageBox({
            type: 'warning',
            buttons: ['Replace slots', 'Cancel'],
            defaultId: 1,
            cancelId: 1,
            title: 'Load command list',
            message: `Replace the slots with these ${shown.length} commands?`,
            detail: 'The commands in the slots are overwritten. Save them first if you want to keep them.',
        });
        if (response === 0)
            dispatch(actions.loadCommands(shown.map(toCommand)));
    };

    return (
        <div className="atcmder-view atcmder-at-view">
            <div className="atcmder-commands-wrap atcmder-slots">
                <CommandPanel compact />
            </div>
            <div className="atcmder-terminal">
                <div className="atcmder-toolbar">
                    <strong>{deviceText}</strong>
                    {(choice !== 'auto' || detected) && (
                        <span>→ {FAMILY_LABEL[family]}</span>
                    )}
                    <div className="atcmder-spacer" />
                    <select
                        className="form-control form-control-sm atcmder-family"
                        value={choice}
                        title="Which AT command list to show"
                        onChange={e =>
                            dispatch(
                                actions.setOptions({
                                    modemFamily: e.target
                                        .value as FamilySetting,
                                })
                            )
                        }
                    >
                        <option value="auto">Follow device</option>
                        <option value="nrf91x1">nRF91x1</option>
                        <option value="nrf9160">nRF9160</option>
                        <option value="nrf93m1">nRF93M1</option>
                        <option value="nrf5">nRF5x Series</option>
                    </select>
                    {choice !== 'auto' && (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openUrl(REFERENCE_URL[family])}
                        >
                            Open reference
                        </Button>
                    )}
                </div>

                <div className="atcmder-toolbar">
                    <input
                        className="form-control form-control-sm"
                        placeholder="Search command or description..."
                        title="Searches the command and its description; every word you type has to match"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                    />
                    <Button
                        variant="secondary"
                        size="sm"
                        title="Add your own AT command to this list"
                        onClick={() =>
                            setDraft({ text: '', description: '', group: '' })
                        }
                    >
                        + Custom
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        title="Add custom AT commands from a .yaml / .json / .txt file"
                        onClick={loadCustomFile}
                    >
                        Load custom...
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={customCommands.length === 0}
                        title="Save your custom AT commands (with their groups) to a .yaml file"
                        onClick={saveCustomFile}
                    >
                        Save custom...
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={shown.length === 0}
                        title="Replace the slots with the commands shown"
                        onClick={loadCategory}
                    >
                        Load {shown.length} into slots
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        title="Empty all the slots"
                        onClick={clearSlots}
                    >
                        Clear slots
                    </Button>
                </div>

                {draft && (
                    <div className="atcmder-toolbar atcmder-custom-form">
                        {groupError && (
                            <span className="atcmder-form-error">
                                {groupError}
                            </span>
                        )}
                        <input
                            className="form-control form-control-sm atcmder-mono"
                            placeholder='AT command, e.g. AT%XYZ="1"'
                            value={draft.text}
                            onChange={e =>
                                setDraft({ ...draft, text: e.target.value })
                            }
                            // eslint-disable-next-line jsx-a11y/no-autofocus
                            autoFocus
                        />
                        <input
                            className="form-control form-control-sm"
                            placeholder="Description (optional)"
                            value={draft.description}
                            onChange={e =>
                                setDraft({
                                    ...draft,
                                    description: e.target.value,
                                })
                            }
                        />
                        <input
                            className="form-control form-control-sm"
                            placeholder="Group (default: Custom)"
                            title={
                                groupError ??
                                'Group the command is listed under. Only new groups can be created; the built-in groups cannot be added to.'
                            }
                            list="atcmder-custom-groups"
                            value={draft.group}
                            onChange={e =>
                                setDraft({ ...draft, group: e.target.value })
                            }
                        />
                        <datalist id="atcmder-custom-groups">
                            {customGroups.map(g => (
                                <option key={g} value={g} />
                            ))}
                        </datalist>
                        <Button
                            variant="primary"
                            size="sm"
                            disabled={!draft.text.trim() || !!groupError}
                            onClick={() => {
                                dispatch(actions.saveCustomCommand(draft));
                                setDraft(undefined);
                            }}
                        >
                            {draft.id ? 'Update' : 'Add'}
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setDraft(undefined)}
                        >
                            Cancel
                        </Button>
                    </div>
                )}

                <div className="atcmder-chips">
                    {['All', ...groups].map(c => (
                        <button
                            key={c}
                            type="button"
                            className={`atcmder-chip${
                                c === category ? ' atcmder-chip-on' : ''
                            }`}
                            onClick={() => setCategory(c)}
                        >
                            {c} {counts[c] ?? 0}
                        </button>
                    ))}
                </div>

                <div className="atcmder-catalog">
                    {shown.map(c => (
                        <div
                            key={c.customId ?? c.text}
                            className="atcmder-catalog-row"
                            draggable
                            onDragStart={e => {
                                e.dataTransfer.effectAllowed = 'copy';
                                e.dataTransfer.setData(
                                    AT_DRAG_TYPE,
                                    JSON.stringify(toCommand(c))
                                );
                            }}
                            role="button"
                            tabIndex={0}
                            title={`Click to put into ${
                                targetSlot !== undefined
                                    ? `slot ${targetSlot + 1}`
                                    : 'the next empty slot'
                            }`}
                            onClick={() =>
                                dispatch(actions.placeCommand(toCommand(c)))
                            }
                            onKeyDown={e =>
                                e.key === 'Enter' &&
                                dispatch(actions.placeCommand(toCommand(c)))
                            }
                        >
                            <div className="atcmder-catalog-text">
                                <code className="atcmder-mono">{c.text}</code>
                                <span>{c.description}</span>
                            </div>
                            {c.customId && (
                                <>
                                    <span className="atcmder-tag atcmder-tag-custom">
                                        Custom
                                    </span>
                                    <button
                                        type="button"
                                        className="atcmder-icon-btn"
                                        title="Edit"
                                        onClick={e => {
                                            e.stopPropagation();
                                            setDraft({
                                                id: c.customId,
                                                text: c.text,
                                                description:
                                                    customCommands.find(
                                                        x => x.id === c.customId
                                                    )?.description ?? '',
                                                group:
                                                    customCommands.find(
                                                        x => x.id === c.customId
                                                    )?.group ?? '',
                                            });
                                        }}
                                    >
                                        ✎
                                    </button>
                                    <button
                                        type="button"
                                        className="atcmder-icon-btn"
                                        title="Delete"
                                        onClick={e => {
                                            e.stopPropagation();
                                            dispatch(
                                                actions.removeCustomCommand(
                                                    c.customId as string
                                                )
                                            );
                                        }}
                                    >
                                        ✕
                                    </button>
                                </>
                            )}
                            {c.only && (
                                <span className="atcmder-tag">
                                    {FAMILY_LABEL[c.only[0]].split(' ')[0]} only
                                </span>
                            )}
                        </div>
                    ))}
                    {shown.length === 0 && (
                        <p className="atcmder-empty">No commands match.</p>
                    )}
                </div>
                <div className="atcmder-toolbar atcmder-note">
                    <span>
                        Drag or click a command to place it in a slot. See{' '}
                        <em>HELP</em> for details.
                    </span>
                    <div className="atcmder-spacer" />
                    {family !== 'nrf5' && (
                        <span className="atcmder-docs-status">
                            {docsStatus}
                        </span>
                    )}
                    {family !== 'nrf5' && (
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={familyDocs.state === 'checking'}
                            title="Read the AT command list from the technical documentation again"
                            onClick={() => refreshDocsCatalog()}
                        >
                            Update
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
};
