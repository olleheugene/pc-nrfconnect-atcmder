/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React, { useEffect, useRef } from 'react';
import { dialog, getCurrentWindow } from '@electron/remote';
import { Button, Toggle } from '@nordicsemiconductor/pc-nrfconnect-shared';
import fs from 'fs';

import {
    cancelUpload,
    clearDfuLog,
    readImages,
    resetViaSmp,
    setDfuOptions,
    setImageFile,
    startUpload,
    useDfu,
} from '../core/dfuStore';
import { connectSerial, disconnectSerial } from './atcmderSlice';
import { useAtcmder, useAtcmderDispatch } from './hooks';

const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`;

/* MCUboot serial recovery through `nrfutil mcu-manager`: upload a new application image. */
export default () => {
    const dispatch = useAtcmderDispatch();
    const { connected, settings } = useAtcmder();
    const dfu = useDfu();
    const { busy, size, percent, startedAt } = dfu;
    // Like the terminal, the DFU operations need the connection made in the side panel.
    const ready = connected;
    const seconds = startedAt ? (Date.now() - startedAt) / 1000 : 0;
    // The log follows the newest line.
    const logEl = useRef<HTMLPreElement>(null);
    useEffect(() => {
        const el = logEl.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [dfu.log]);
    const sent = (size * percent) / 100;
    // In slot mode the list the device reported decides how many slots there are.
    const slots = dfu.images?.length ? dfu.images.length : 4;
    // nrfutil opens the port itself, so the terminal's connection is closed first and, unless the
    // device was reset, opened again afterwards.
    const job = () => ({
        target: { port: settings.port, baudRate: settings.baudRate },
        release: async () => {
            if (!connected) return false;
            await dispatch(disconnectSerial());
            return true;
        },
        restore: async () => {
            // Give nrfutil a moment to let go of the port.
            await new Promise(resolve => {
                setTimeout(resolve, 500);
            });
            await dispatch(connectSerial());
        },
    });

    const choose = async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(
            getCurrentWindow(),
            {
                title: 'Select the firmware image',
                filters: [
                    {
                        name: 'Firmware (.bin, .hex, .zip)',
                        extensions: ['bin', 'hex', 'zip'],
                    },
                    { name: 'All files', extensions: ['*'] },
                ],
                properties: ['openFile'],
            }
        );
        if (canceled || !filePaths[0]) return;
        setImageFile(filePaths[0], fs.statSync(filePaths[0]).size);
    };

    return (
        <div className="atcmder-dfu">
            <div className="atcmder-help">
                <h4>DFU - MCUboot serial recovery</h4>
                <p>
                    Uploads an application image to a device in MCUboot serial
                    recovery mode.
                </p>
                <ol>
                    <li>
                        Put the device in serial recovery mode (usually hold the
                        recovery button while resetting it).
                    </li>
                    <li>
                        Select the device and its serial port in the side panel
                        and press Connect to port.
                    </li>
                    <li>Select the image file and press Upload.</li>
                </ol>
                <p>
                    {ready
                        ? `Port: ${settings.port} @ ${settings.baudRate} bps`
                        : 'Not connected: connect to the port in the side panel.'}
                </p>
            </div>

            <div className="atcmder-help">
                <h4>Image</h4>
                <div className="atcmder-dfu-form">
                    <span className="atcmder-dfu-label">Image file</span>
                    <div className="atcmder-dfu-field">
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={choose}
                        >
                            Select image...
                        </Button>
                        <span
                            className="atcmder-mono atcmder-dfu-file"
                            title={dfu.filePath ?? undefined}
                        >
                            {dfu.fileName
                                ? `${dfu.fileName} (${kib(size)})`
                                : 'No file selected'}
                        </span>
                    </div>
                    <label
                        className="atcmder-dfu-label"
                        htmlFor="atcmder-dfu-mode"
                        title="Image number: the number is the MCUboot image. Slot: the number selects the slot directly (MCUboot built with CONFIG_BOOT_SERIAL_DIRECT_IMAGE_UPLOAD)."
                    >
                        Target
                    </label>
                    <div className="atcmder-dfu-field">
                        <select
                            id="atcmder-dfu-mode"
                            value={dfu.targetMode}
                            disabled={busy}
                            onChange={e =>
                                setDfuOptions({
                                    targetMode: e.target.value as
                                        | 'image'
                                        | 'slot',
                                })
                            }
                        >
                            <option value="image">Image number</option>
                            <option value="slot">Slot</option>
                        </select>
                        {dfu.targetMode === 'image' ? (
                            <input
                                type="number"
                                className="form-control form-control-sm atcmder-dfu-number"
                                min={0}
                                max={15}
                                step={1}
                                value={dfu.imageIndex}
                                disabled={busy}
                                onChange={e =>
                                    setDfuOptions({
                                        imageIndex: Math.max(
                                            0,
                                            Math.min(
                                                15,
                                                Math.floor(
                                                    Number(e.target.value)
                                                ) || 0
                                            )
                                        ),
                                    })
                                }
                            />
                        ) : (
                            <select
                                value={Math.min(dfu.slotIndex, slots - 1)}
                                disabled={busy}
                                title="The slots the device reported; read the image list first to see them"
                                onChange={e =>
                                    setDfuOptions({
                                        slotIndex: Number(e.target.value),
                                    })
                                }
                            >
                                {Array.from({ length: slots }, (_, n) => (
                                    <option key={n} value={n}>
                                        {`Slot ${n}${
                                            dfu.images?.[n]
                                                ? ` (${dfu.images[n].hash.slice(
                                                      0,
                                                      8
                                                  )})`
                                                : ''
                                        }`}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                    <span className="atcmder-dfu-label">After upload</span>
                    <div className="atcmder-dfu-field">
                        <Toggle
                            label="Reset when done"
                            isToggled={dfu.resetAfter}
                            onToggle={v => setDfuOptions({ resetAfter: v })}
                        />
                    </div>
                </div>
                <div className="atcmder-dfu-actions">
                    {busy && startedAt && percent < 100 ? (
                        <Button
                            variant="danger"
                            size="sm"
                            onClick={cancelUpload}
                        >
                            Cancel
                        </Button>
                    ) : (
                        <Button
                            variant="primary"
                            size="sm"
                            disabled={!ready || !dfu.filePath || busy}
                            onClick={() => startUpload(job())}
                        >
                            Upload
                        </Button>
                    )}
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={!ready || busy}
                        onClick={() => readImages(job())}
                    >
                        Read image list
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={!ready || busy}
                        title="Reset the device (leaves serial recovery mode)"
                        onClick={() => resetViaSmp(job())}
                    >
                        Reset device
                    </Button>
                </div>
                {(busy || percent > 0) && size > 0 && (
                    <div className="atcmder-dfu-progress">
                        <div className="atcmder-dfu-bar">
                            <div style={{ width: `${percent}%` }} />
                        </div>
                        <span>
                            {percent}% ({kib(sent)} / {kib(size)}
                            {seconds > 0 && sent > 0
                                ? `, ${(sent / 1024 / seconds).toFixed(
                                      1
                                  )} KiB/s`
                                : ''}
                            )
                        </span>
                    </div>
                )}
            </div>

            {dfu.images && (
                <div className="atcmder-help">
                    <h4>Images on the device</h4>
                    {dfu.images.length === 0 ? (
                        <p>No images reported.</p>
                    ) : (
                        <table className="atcmder-shortcuts">
                            <thead>
                                <tr>
                                    <td>Image</td>
                                    <td>Slot</td>
                                    <td>Version</td>
                                    <td>Hash</td>
                                    <td>Flags</td>
                                </tr>
                            </thead>
                            <tbody>
                                {dfu.images.map(i => (
                                    <tr key={`${i.image}-${i.slot}-${i.hash}`}>
                                        <td>{i.image ?? 0}</td>
                                        <td>{i.slot}</td>
                                        <td>{i.version}</td>
                                        <td className="atcmder-mono">
                                            {i.hash.slice(0, 12)}
                                        </td>
                                        <td>
                                            {[
                                                i.active && 'active',
                                                i.confirmed && 'confirmed',
                                                i.pending && 'pending',
                                                i.permanent && 'permanent',
                                                i.bootable && 'bootable',
                                            ]
                                                .filter(Boolean)
                                                .join(', ')}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}

            <div className="atcmder-help atcmder-dfu-log">
                <h4>
                    Log{' '}
                    <button
                        type="button"
                        className="atcmder-icon-btn"
                        title="Clear the log"
                        onClick={clearDfuLog}
                    >
                        ✕
                    </button>
                </h4>
                <pre ref={logEl} className="atcmder-mono">
                    {dfu.log.join('\n')}
                </pre>
            </div>
        </div>
    );
};
