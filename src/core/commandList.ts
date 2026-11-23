/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* Predefined command lists - the same YAML format as the Python app's `atcmder_predefined_cmd_N.yaml`. */
import yaml from 'js-yaml';

export const PAGE_SIZE = 10;
/* Slots per page in the AT COMMANDS tab (the TERMINAL tab pages by PAGE_SIZE). */
export const AT_SLOTS = 10;
export const MIN_GROUPS = 3;
export const MAX_GROUPS = 10;

export interface CommandItem {
    index: number;
    checked: boolean;
    title: { text: string; disabled: boolean };
    /* Seconds to wait after this command in a sequential send. */
    time: number;
    hexmode: boolean;
}

export const emptyItem = (index: number): CommandItem => ({
    index,
    checked: false,
    title: { text: '', disabled: false },
    time: 1,
    hexmode: false,
});

/* A list always holds whole pages, so every row on screen has a backing item. */
export const padToPage = (
    items: CommandItem[],
    minPages = 1
): CommandItem[] => {
    const byIndex = new Map(items.map(i => [i.index, i]));
    const max = items.reduce((m, i) => Math.max(m, i.index), -1);
    const pages = Math.max(minPages, Math.ceil((max + 1) / PAGE_SIZE));
    return Array.from(
        { length: pages * PAGE_SIZE },
        (_, i) => byIndex.get(i) ?? emptyItem(i)
    );
};

export const validateCommandList = (data: unknown): string | undefined => {
    if (!Array.isArray(data))
        return 'The YAML file must contain an array of command objects';
    for (let i = 0; i < data.length; i += 1) {
        const item = data[i];
        if (typeof item !== 'object' || item === null)
            return `Item ${i} is not an object`;
        const it = item as Record<string, unknown>;
        if (!Number.isInteger(it.index) || (it.index as number) < 0)
            return `Item ${i} has an invalid index: must be a non-negative integer`;
        if (typeof it.checked !== 'boolean')
            return `Item ${i} has an invalid checked value: must be boolean`;
        const title = it.title as Record<string, unknown> | undefined;
        if (typeof title !== 'object' || title === null)
            return `Item ${i} has an invalid title: must be an object`;
        if (typeof title.text !== 'string')
            return `Item ${i} title text must be a string`;
        if (typeof title.disabled !== 'boolean')
            return `Item ${i} title disabled must be boolean`;
        if (typeof it.time !== 'number' || it.time < 0)
            return `Item ${i} has an invalid time: must be a non-negative number`;
    }
    return undefined;
};

export const parseCommandList = (text: string): CommandItem[] => {
    const data = yaml.load(text);
    const error = validateCommandList(data);
    if (error) throw new Error(error);
    return padToPage(
        (data as CommandItem[]).map(i => ({
            index: i.index,
            checked: i.checked,
            title: { text: i.title.text, disabled: i.title.disabled },
            time: i.time,
            hexmode: i.hexmode === true,
        }))
    );
};

export const serializeCommandList = (items: CommandItem[]) =>
    yaml.dump(items, { lineWidth: -1, noRefs: true });

export const defaultGroups = (count = MIN_GROUPS) =>
    Array.from({ length: count }, () => padToPage([]));
