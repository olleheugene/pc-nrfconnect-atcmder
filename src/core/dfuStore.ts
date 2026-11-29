/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* State of the DFU tab; outside the component so that a running upload survives a tab change. */
import { useEffect, useState } from 'react';

import {
    echo,
    type ImageSlot,
    listImages,
    resetDevice,
    uploadImage,
} from './dfu';

export interface DfuState {
    filePath?: string;
    fileName?: string;
    image?: Buffer;
    imageIndex: number;
    resetAfter: boolean;
    busy: boolean;
    sent: number;
    total: number;
    startedAt?: number;
    images?: ImageSlot[];
    log: string[];
}

let state: DfuState = {
    imageIndex: 0,
    resetAfter: true,
    busy: false,
    sent: 0,
    total: 0,
    log: [],
};
const listeners = new Set<() => void>();
let abort: AbortController | undefined;

const set = (changes: Partial<DfuState>) => {
    state = { ...state, ...changes };
    listeners.forEach(l => l());
};

const stamp = () => new Date().toLocaleTimeString();
const log = (line: string) =>
    set({ log: [...state.log, `${stamp()}  ${line}`].slice(-200) });

export const getDfuState = () => state;
export const useDfu = () => {
    const [, update] = useState(0);
    useEffect(() => {
        const l = () => update(n => n + 1);
        listeners.add(l);
        return () => {
            listeners.delete(l);
        };
    }, []);
    return state;
};

export const setDfuOptions = (
    changes: Partial<Pick<DfuState, 'imageIndex' | 'resetAfter'>>
) => set(changes);

export const setImageFile = (filePath: string, image: Buffer) =>
    set({
        filePath,
        fileName: filePath.split(/[\\/]/).pop(),
        image,
        sent: 0,
        total: image.length,
        startedAt: undefined,
    });

export const clearDfuLog = () => set({ log: [] });

const run = async (what: string, job: () => Promise<void>) => {
    if (state.busy) return;
    set({ busy: true });
    log(what);
    try {
        await job();
    } catch (e) {
        log(`Failed: ${(e as Error).message}`);
    } finally {
        set({ busy: false });
        abort = undefined;
    }
};

export const readImages = () =>
    run('Reading the image list...', async () => {
        const images = await listImages();
        set({ images });
        log(
            images.length
                ? `${images.length} image slot(s) reported`
                : 'The device reported no images'
        );
    });

export const testConnection = () =>
    run('Sending an echo request...', async () => {
        const answer = await echo('ATCMDer');
        log(`The device answered: "${answer}"`);
    });

export const resetViaSmp = () =>
    run('Resetting the device...', async () => {
        await resetDevice();
        log('Reset request sent');
    });

export const startUpload = () =>
    run('Uploading the image...', async () => {
        const { image, resetAfter, imageIndex } = state;
        if (!image) throw new Error('Select an image file first');
        abort = new AbortController();
        set({ sent: 0, total: image.length, startedAt: Date.now() });
        const sha = await uploadImage(image, {
            imageIndex,
            signal: abort.signal,
            onProgress: (sent, total) => set({ sent, total }),
        });
        log(`Upload finished (SHA-256 ${sha.slice(0, 16)}...)`);
        if (resetAfter) {
            log('Resetting the device...');
            await resetDevice();
            log('Reset request sent');
        }
    });

export const cancelUpload = () => abort?.abort();
