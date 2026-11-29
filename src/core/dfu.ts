/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* MCUboot serial recovery: MCUmgr (SMP) commands over the connected serial port. */
import { createHash } from 'crypto';

import {
    buildSmp,
    type Cbor,
    Group,
    ImageId,
    Op,
    OsId,
    parseSmp,
    serialFrames,
    SmpDeframer,
} from './smp';
import { isOpen, setRawTap, writeBytes } from './serial';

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

const REQUEST_TIMEOUT_MS = 3000;
const RETRIES = 3;
/* Image bytes per upload request; the framed packet stays well below the 512 bytes MCUboot accepts. */
export const UPLOAD_CHUNK = 256;

let seq = 0;
let busy = false;

type Body = { [key: string]: Cbor };

/* One request and its answer; the received bytes are not shown in the terminal meanwhile. */
const request = (
    op: number,
    group: number,
    id: number,
    body: Cbor,
    timeoutMs = REQUEST_TIMEOUT_MS,
    expectAnswer = true
) =>
    new Promise<Body | null>((resolve, reject) => {
        if (!isOpen()) {
            reject(new Error('Not connected to a serial port'));
            return;
        }
        seq = (seq + 1) & 0xff;
        const mine = seq;
        const deframer = new SmpDeframer();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const done = (fn: () => void) => {
            if (timer) clearTimeout(timer);
            setRawTap(undefined);
            fn();
        };
        timer = setTimeout(
            () =>
                done(() =>
                    expectAnswer
                        ? reject(new Error('No answer from the device'))
                        : resolve(null)
                ),
            timeoutMs
        );
        setRawTap(chunk => {
            deframer.feed(chunk).forEach(packet => {
                try {
                    const { header, body: answer } = parseSmp(packet);
                    if (header.seq !== mine || header.op !== op + 1) return;
                    const map = (answer ?? {}) as Body;
                    const err = map.err as Body | undefined;
                    if (typeof map.rc === 'number' && map.rc !== 0)
                        done(() => reject(new Error(`Device error rc=${map.rc}`)));
                    else if (err && typeof err.rc === 'number')
                        done(() =>
                            reject(
                                new Error(
                                    `Device error group=${err.group} rc=${err.rc}`
                                )
                            )
                        );
                    else done(() => resolve(map));
                } catch (e) {
                    done(() => reject(e as Error));
                }
            });
        });
        (async () => {
            const lines = serialFrames(buildSmp(op, group, id, mine, body));
            // eslint-disable-next-line no-restricted-syntax
            for (const line of lines) await writeBytes(line);
        })().catch(e => done(() => reject(e as Error)));
    });

const withRetries = async <T>(run: () => Promise<T>, signal?: AbortSignal) => {
    let last: Error | undefined;
    for (let attempt = 0; attempt < RETRIES; attempt += 1) {
        if (signal?.aborted) throw new Error('Cancelled');
        try {
            // eslint-disable-next-line no-await-in-loop
            return await run();
        } catch (e) {
            last = e as Error;
            // The device answered with an error: asking again does not help.
            if (!last.message.startsWith('No answer')) throw last;
        }
    }
    throw last ?? new Error('Failed');
};

/* Only one DFU operation at a time. */
const exclusive = async <T>(run: () => Promise<T>) => {
    if (busy) throw new Error('Another DFU operation is running');
    busy = true;
    try {
        return await run();
    } finally {
        busy = false;
        setRawTap(undefined);
    }
};

export const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

export const listImages = () =>
    exclusive(async () => {
        const answer = await withRetries(() =>
            request(Op.Read, Group.Image, ImageId.State, null)
        );
        const images = (answer?.images ?? []) as Body[];
        return images.map<ImageSlot>(i => ({
            image: typeof i.image === 'number' ? i.image : undefined,
            slot: Number(i.slot ?? 0),
            version: String(i.version ?? ''),
            hash: i.hash instanceof Uint8Array ? hex(i.hash) : '',
            bootable: i.bootable === true,
            pending: i.pending === true,
            confirmed: i.confirmed === true,
            active: i.active === true,
            permanent: i.permanent === true,
        }));
    });

export const echo = (text: string) =>
    exclusive(async () => {
        const answer = await withRetries(() =>
            request(Op.Write, Group.Os, OsId.Echo, { d: text })
        );
        return String(answer?.r ?? '');
    });

/* The device restarts and may not answer any more. */
export const resetDevice = () =>
    exclusive(async () => {
        await request(Op.Write, Group.Os, OsId.Reset, {}, 1500, false);
    });

export const uploadImage = (
    image: Buffer,
    options: {
        imageIndex: number;
        onProgress: (sent: number, total: number) => void;
        signal: AbortSignal;
    }
) =>
    exclusive(async () => {
        const sha = createHash('sha256').update(image).digest();
        let off = 0;
        options.onProgress(0, image.length);
        while (off < image.length) {
            if (options.signal.aborted) throw new Error('Cancelled');
            const end = Math.min(off + UPLOAD_CHUNK, image.length);
            const body: Body =
                off === 0
                    ? {
                          image: options.imageIndex,
                          len: image.length,
                          off,
                          sha: new Uint8Array(sha),
                          data: new Uint8Array(image.subarray(off, end)),
                      }
                    : { off, data: new Uint8Array(image.subarray(off, end)) };
            // eslint-disable-next-line no-await-in-loop
            const answer = await withRetries(
                () => request(Op.Write, Group.Image, ImageId.Upload, body),
                options.signal
            );
            // The device says where it wants the next bytes; that also resumes after a lost answer.
            const next = answer?.off;
            off = typeof next === 'number' ? next : end;
            options.onProgress(Math.min(off, image.length), image.length);
        }
        return hex(sha);
    });
