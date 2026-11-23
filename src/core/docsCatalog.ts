/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * AT command list from Nordic's technical documentation (docs.nordicsemi.com).
 *
 * At startup the table of contents of the AT command reference of each modem family is fetched: every
 * command of the reference becomes an entry. The result is cached, so that without an internet
 * connection the list of the last successful check is used; without a cache only the built-in list is
 * shown. The date of the check is kept so that the UI can tell how old the list is.
 */
import https from 'https';

import type { AtEntry, ModemFamily } from './atCatalog';

/* Maps of the AT command references on docs.nordicsemi.com (Fluid Topics map ids). */
export type DocFamily = Exclude<ModemFamily, 'nrf5'>;
const MAP_ID: Record<DocFamily, string> = {
    nrf9160: 'a9hNfce_cGoQ_yc53n~QEg',
    nrf91x1: 'sQuzw4~0kWck7WgIb4K78w',
    nrf93m1: 'CpumuGVHzYOTUs84qeRELQ',
};
const tocUrl = (family: DocFamily) =>
    `https://docs.nordicsemi.com/api/khub/maps/${MAP_ID[family]}/toc`;

const STORAGE_KEY = 'atcmder.docsCatalog.v2';
const TIMEOUT_MS = 10000;
const MAX_BYTES = 8 * 1024 * 1024;
// A table of contents with fewer commands than this is taken as a bad answer.
const MIN_COMMANDS = 20;

/* Short group names for the sections of the references (the others lose their trailing "commands"). */
const SECTION_NAMES: Record<string, string> = {
    'Mobile termination control and status commands': 'MT control & status',
    'SiP pin configuration': 'SiP pins',
    'HTTP and HTTPS commands': 'HTTP / HTTPS',
};
export const groupName = (section: string) =>
    SECTION_NAMES[section] ??
    (section.replace(/\s+commands$/i, '').trim() || section);

export interface TocNode {
    title?: string;
    children?: TocNode[];
}

const hasForm = (node: TocNode) =>
    (node.children ?? []).some(c =>
        /^(Set|Read|Test) command/.test(c.title ?? '')
    );

/* Turns the table of contents of an AT command reference into catalog entries. */
export const entriesFromToc = (toc: TocNode[]): AtEntry[] => {
    const out: AtEntry[] = [];
    const seen = new Set<string>();
    const visit = (node: TocNode, section: string) => {
        const title = node.title ?? '';
        const token = /\s((?:AT)?[+%#][A-Za-z0-9_]+)$/.exec(title)?.[1];
        if (token && hasForm(node)) {
            const forms = (node.children ?? []).map(c => c.title ?? '');
            const base = token.startsWith('AT') ? token : `AT${token}`;
            // The read command is the safe one to send; otherwise test, otherwise the set command.
            const text = forms.some(f => f.startsWith('Read command'))
                ? `${base}?`
                : forms.some(f => f.startsWith('Test command'))
                ? `${base}=?`
                : `${base}=`;
            if (!seen.has(text)) {
                seen.add(text);
                out.push({
                    category: groupName(section),
                    text,
                    description: title
                        .slice(0, title.length - token.length)
                        .trim(),
                });
            }
        }
        (node.children ?? []).forEach(c => visit(c, section));
    };
    // The root is the title of the reference; its children are the sections.
    toc.forEach(root =>
        (root.children ?? []).forEach(sec => visit(sec, sec.title ?? ''))
    );
    return out;
};

const getJson = (url: string) =>
    new Promise<unknown>((resolve, reject) => {
        const req = https.get(
            url,
            {
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'ATCMDer',
                },
            },
            res => {
                if (res.statusCode !== 200) {
                    res.resume();
                    reject(new Error(`HTTP ${res.statusCode}`));
                    return;
                }
                const chunks: Buffer[] = [];
                let size = 0;
                res.on('data', (c: Buffer) => {
                    size += c.length;
                    if (size > MAX_BYTES) req.destroy(new Error('Too large'));
                    else chunks.push(c);
                });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(Buffer.concat(chunks).toString()));
                    } catch (e) {
                        reject(e);
                    }
                });
            }
        );
        req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('Timeout')));
        req.on('error', reject);
    });

const today = () => {
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

export interface FamilyDocs {
    /* Day the list was last read from the documentation (YYYY-MM-DD). */
    date?: string;
    entries: AtEntry[];
    state: 'idle' | 'checking' | 'online' | 'offline';
}

type DocsState = Record<DocFamily, FamilyDocs>;

export const FAMILIES: DocFamily[] = ['nrf9160', 'nrf91x1', 'nrf93m1'];

const loadCache = (): DocsState => {
    const state = Object.fromEntries(
        FAMILIES.map(f => [f, { entries: [], state: 'idle' } as FamilyDocs])
    ) as DocsState;
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
        FAMILIES.forEach(f => {
            const s = saved?.[f];
            if (s && Array.isArray(s.entries) && typeof s.date === 'string')
                state[f] = { date: s.date, entries: s.entries, state: 'idle' };
        });
    } catch {
        // no usable cache
    }
    return state;
};

const saveCache = (state: DocsState) => {
    try {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(
                Object.fromEntries(
                    FAMILIES.map(f => [
                        f,
                        { date: state[f].date, entries: state[f].entries },
                    ])
                )
            )
        );
    } catch {
        // best effort
    }
};

let current = loadCache();
const listeners = new Set<() => void>();
const set = (family: DocFamily, changes: Partial<FamilyDocs>) => {
    current = { ...current, [family]: { ...current[family], ...changes } };
    listeners.forEach(l => l());
};

export const getDocsState = () => current;
export const subscribeDocs = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/* Reads the lists from the documentation; whatever fails keeps the cached list. */
export const refreshDocsCatalog = async () => {
    await Promise.all(
        FAMILIES.map(async family => {
            set(family, { state: 'checking' });
            try {
                const toc = (await getJson(tocUrl(family))) as TocNode[];
                const entries = entriesFromToc(toc);
                if (entries.length < MIN_COMMANDS)
                    throw new Error('Unexpected table of contents');
                set(family, { entries, date: today(), state: 'online' });
                saveCache(current);
            } catch {
                set(family, { state: 'offline' });
            }
        })
    );
};
