/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * MCUboot serial recovery through `nrfutil mcu-manager serial`, Nordic's own MCUmgr implementation.
 * nrfutil opens the serial port itself, so the connection of the terminal has to be closed first.
 */
import { getModule } from '@nordicsemiconductor/pc-nrfconnect-shared/nrfutil';

export interface ImageSlot {
    image?: number;
    slot: number;
    version: string;
    hash: string;
    bootable: boolean;
    pending: boolean;
    confirmed: boolean;
    active: boolean;
    permanent: boolean;
}

export interface SerialTarget {
    port: string;
    baudRate: number;
}

type Json = { [key: string]: unknown };

const portArgs = ({ port, baudRate }: SerialTarget) => [
    '--serial-port',
    `port=${port},baud_rate=${baudRate}`,
];

const run = async (
    args: string[],
    options: {
        onProgress?: (percent: number) => void;
        controller?: AbortController;
    } = {}
) => {
    const sandbox = await getModule('mcu-manager');
    return sandbox.spawnNrfutilSubcommand<unknown>(
        'serial',
        args,
        progress => options.onProgress?.(progress.totalProgressPercentage),
        undefined,
        undefined,
        options.controller
    );
};

const toHex = (value: unknown) => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value))
        return value.map(b => Number(b).toString(16).padStart(2, '0')).join('');
    return '';
};

const pick = (o: Json, ...keys: string[]) => {
    const found = Object.keys(o).find(k =>
        keys.includes(k.toLowerCase().replace(/[_-]/g, ''))
    );
    return found === undefined ? undefined : o[found];
};

const toImage = (o: Json): ImageSlot => ({
    image: typeof pick(o, 'image') === 'number' ? (pick(o, 'image') as number) : undefined,
    slot: Number(pick(o, 'slot') ?? 0),
    version: String(pick(o, 'version') ?? ''),
    hash: toHex(pick(o, 'hash')),
    bootable: pick(o, 'bootable') === true,
    pending: pick(o, 'pending') === true,
    confirmed: pick(o, 'confirmed') === true,
    active: pick(o, 'active') === true,
    permanent: pick(o, 'permanent') === true,
});

/* nrfutil prints the image list as JSON; look for the entries wherever they are nested. */
export const findImages = (data: unknown): ImageSlot[] => {
    const found: ImageSlot[] = [];
    const walk = (value: unknown) => {
        if (Array.isArray(value)) {
            value.forEach(walk);
        } else if (value && typeof value === 'object') {
            const o = value as Json;
            if (pick(o, 'slot') !== undefined && pick(o, 'version') !== undefined)
                found.push(toImage(o));
            else Object.values(o).forEach(walk);
        }
    };
    walk(data);
    return found;
};

export const listImages = async (target: SerialTarget) => {
    const result = await run([...portArgs(target), 'image-list']);
    return { images: findImages(result), raw: JSON.stringify(result) };
};

/* `file` may be a .bin, .hex or a multi-image .zip package; the image number is then ignored. */
export const uploadImage = (
    target: SerialTarget,
    file: string,
    options: {
        imageNumber: number;
        onProgress: (percent: number) => void;
        controller: AbortController;
    }
) =>
    run(
        [
            ...portArgs(target),
            'image-upload',
            '--firmware',
            file,
            ...(file.toLowerCase().endsWith('.zip')
                ? []
                : ['--image-number', String(options.imageNumber)]),
        ],
        { onProgress: options.onProgress, controller: options.controller }
    );

export const resetDevice = (target: SerialTarget) =>
    run([...portArgs(target), 'reset']);
