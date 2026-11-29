/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React from 'react';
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
    testConnection,
    useDfu,
} from '../core/dfuStore';
import { useAtcmder } from './hooks';

const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`;

/* MCUboot serial recovery (MCUmgr over the serial port): upload a new application image. */
export default () => {
    const { connected, settings } = useAtcmder();
    const dfu = useDfu();
    const { busy, image, sent, total, startedAt } = dfu;
    const percent = total ? Math.floor((sent / total) * 100) : 0;
    const seconds = startedAt ? (Date.now() - startedAt) / 1000 : 0;

    const choose = async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(
            getCurrentWindow(),
            {
                title: 'Select the firmware image',
                filters: [
                    { name: 'Signed image', extensions: ['bin'] },
                    { name: 'All files', extensions: ['*'] },
                ],
                properties: ['openFile'],
            }
        );
        if (canceled || !filePaths[0]) return;
        setImageFile(filePaths[0], fs.readFileSync(filePaths[0]));
    };

    return (
        <div className="atcmder-dfu">
            <div className="atcmder-help">
                <h4>DFU - MCUboot serial recovery</h4>
                <p>
                    Uploads a signed application image (<code>.bin</code>, for
                    example <code>app_update.bin</code>) to a device that runs
                    MCUboot in serial recovery mode, using MCUmgr over the
                    serial port.
                </p>
                <ol>
                    <li>
                        Put the device in serial recovery mode (usually by
                        holding the recovery button while resetting it).
                    </li>
                    <li>
                        Select its port in the side panel and use the baud rate
                        MCUboot is built with (115200 by default), then{' '}
                        <em>Connect to port</em>. The terminal shows nothing
                        while a DFU operation is running.
                    </li>
                    <li>Select the image file and press Upload.</li>
                </ol>
                <p>
                    {connected
                        ? `Connected to ${settings.port} @ ${settings.baudRate} bps`
                        : 'Not connected: connect to the serial port first.'}
                </p>
            </div>

            <div className="atcmder-help">
                <h4>Image</h4>
                <div className="atcmder-dfu-row">
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={choose}
                    >
                        Select image...
                    </Button>
                    <span className="atcmder-mono">
                        {dfu.fileName
                            ? `${dfu.fileName} (${kib(image?.length ?? 0)})`
                            : 'No file selected'}
                    </span>
                </div>
                <div className="atcmder-dfu-row">
                    <label
                        htmlFor="atcmder-dfu-index"
                        title="The number sent as 'image' in the upload request. Normally it is the MCUboot image number (each image has a primary and a secondary slot); in an MCUboot built with CONFIG_BOOT_SERIAL_DIRECT_IMAGE_UPLOAD it selects the slot directly. Check the MCUboot configuration of your project."
                    >
                        Image / slot number
                    </label>
                    <select
                        id="atcmder-dfu-index"
                        value={dfu.imageIndex}
                        disabled={busy}
                        onChange={e =>
                            setDfuOptions({
                                imageIndex: Number(e.target.value),
                            })
                        }
                    >
                        {[0, 1, 2, 3, 4, 5, 6, 7].map(n => (
                            <option key={n} value={n}>
                                {n}
                            </option>
                        ))}
                    </select>
                    <Toggle
                        label="Reset when done"
                        isToggled={dfu.resetAfter}
                        onToggle={v => setDfuOptions({ resetAfter: v })}
                    />
                </div>
                <div className="atcmder-dfu-row">
                    {busy && startedAt && dfu.sent < dfu.total ? (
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
                            disabled={!connected || !image || busy}
                            onClick={startUpload}
                        >
                            Upload
                        </Button>
                    )}
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={!connected || busy}
                        onClick={readImages}
                    >
                        Read image list
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={!connected || busy}
                        onClick={testConnection}
                    >
                        Echo test
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={!connected || busy}
                        title="Ask the device to reset (leaves serial recovery mode)"
                        onClick={resetViaSmp}
                    >
                        Reset device
                    </Button>
                </div>
                {total > 0 && (
                    <div className="atcmder-dfu-progress">
                        <div className="atcmder-dfu-bar">
                            <div style={{ width: `${percent}%` }} />
                        </div>
                        <span>
                            {percent}% ({kib(sent)} / {kib(total)}
                            {seconds > 0 && sent > 0
                                ? `, ${(sent / 1024 / seconds).toFixed(1)} KiB/s`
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
                <pre className="atcmder-mono">{dfu.log.join('\n')}</pre>
            </div>
        </div>
    );
};
