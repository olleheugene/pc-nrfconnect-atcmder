/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* State of the DFU tab; outside the component so that a running upload survives a tab change. */
import { useEffect, useState } from 'react';

import {
    type ImageSlot,
    listImages,
    resetDevice,
    type SerialTarget,
    uploadImage,
} from './dfu';

export interface DfuState {
    filePath?: string;
    fileName?: string;
    size: number;
    /* What the number of the upload request means: an MCUboot image, or a slot (direct upload). */
    targetMode: 'image' | 'slot';
    imageIndex: number;
    /* Slot chosen in slot mode: the position in the image list, starting at 0. */
    slotIndex: number;
    resetAfter: boolean;
    busy: boolean;
    percent: number;
    startedAt?: number;
    images?: ImageSlot[];
    log: string[];
}

const OPTIONS_KEY = 'atcmder.dfu.v1';
const savedOptions = (): Partial<DfuState> => {
    try {
        const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null');
        return saved && typeof saved === 'object' ? saved : {};
    } catch {
        return {};
    }
};

let state: DfuState = {
    targetMode: 'image',
    imageIndex: 0,
    slotIndex: 0,
    resetAfter: true,
    busy: false,
    size: 0,
    percent: 0,
    log: [],
    ...savedOptions(),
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
    changes: Partial<
        Pick<
            DfuState,
            'targetMode' | 'imageIndex' | 'slotIndex' | 'resetAfter'
        >
    >
) => {
    set(changes);
    try {
        const { targetMode, imageIndex, slotIndex, resetAfter } = state;
        localStorage.setItem(
            OPTIONS_KEY,
            JSON.stringify({ targetMode, imageIndex, slotIndex, resetAfter })
        );
    } catch {
        // best effort
    }
};

/* The number the upload request carries: the image, or in slot mode the slot counted from 1. */
export const uploadNumber = (s: DfuState) =>
    s.targetMode === 'slot' ? s.slotIndex + 1 : s.imageIndex;

export const setImageFile = (filePath: string, size: number) =>
    set({
        filePath,
        fileName: filePath.split(/[\\/]/).pop(),
        size,
        percent: 0,
        startedAt: undefined,
    });

export const clearDfuLog = () => set({ log: [] });

/*
 * Everything here needs the serial port for itself: `release` closes the terminal's connection (and
 * says whether there was one) and `restore` opens it again afterwards. A device that was reset
 * shows up again later, so the connection is then left to the user.
 */
interface Job {
    target: SerialTarget;
    release: () => Promise<boolean>;
    restore: () => Promise<void>;
}

const run = async (
    what: string,
    job: Job,
    work: (markReset: () => void) => Promise<void>
) => {
    if (state.busy) return;
    set({ busy: true });
    log(what);
    let wasConnected = false;
    let reset = false;
    try {
        wasConnected = await job.release();
        await work(() => {
            reset = true;
        });
    } catch (e) {
        log(`Failed: ${(e as Error).message}`);
    } finally {
        if (wasConnected) {
            if (reset)
                log('The device restarted: connect to the port again.');
            else
                try {
                    await job.restore();
                    log('The serial connection was restored');
                } catch (e) {
                    log(`Could not reconnect: ${(e as Error).message}`);
                }
        }
        set({ busy: false });
        abort = undefined;
    }
};

export const readImages = (job: Job) =>
    run('Reading the image list...', job, async () => {
        const { images, raw } = await listImages(job.target);
        set({ images });
        if (images.length) log(`${images.length} image slot(s) reported`);
        else log(`No images found in the answer: ${raw}`);
    });

export const resetViaSmp = (job: Job) =>
    run('Resetting the device...', job, async markReset => {
        await resetDevice(job.target);
        markReset();
        log('The device was reset');
    });

export const startUpload = (job: Job) =>
    run('Uploading the image...', job, async markReset => {
        const { filePath, resetAfter } = state;
        const imageNumber = uploadNumber(state);
        if (!filePath) throw new Error('Select an image file first');
        abort = new AbortController();
        set({ percent: 0, startedAt: Date.now() });
        log(
            state.targetMode === 'slot'
                ? `Target: slot ${state.slotIndex} (request number ${imageNumber})`
                : `Target: image ${imageNumber}`
        );
        await uploadImage(job.target, filePath, {
            imageNumber,
            controller: abort,
            onProgress: percent => set({ percent: Math.floor(percent) }),
        });
        set({ percent: 100 });
        log('Upload finished');
        if (resetAfter) {
            log('Resetting the device...');
            await resetDevice(job.target);
            markReset();
            log('The device was reset');
        }
    });

export const cancelUpload = () => abort?.abort();
