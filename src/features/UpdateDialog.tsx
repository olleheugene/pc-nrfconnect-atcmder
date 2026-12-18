/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* Asks at start-up whether to install a newer release from GitHub, with its release notes. */
import React, { useEffect, useState } from 'react';
import {
    DialogButton,
    GenericDialog,
    getAppDir,
} from '@nordicsemiconductor/pc-nrfconnect-shared';

import { version as currentVersion } from '../../package.json';
import {
    checkForUpdate,
    installUpdate,
    type UpdateInfo,
} from '../core/updater';

const SKIPPED_KEY = 'atcmder.update.skipped';
// The check runs once per start of the app, not again when the side panel is mounted again.
let checked = false;

type Step =
    | { name: 'idle' }
    | { name: 'available' }
    | { name: 'installing'; percent: number; phase: 'download' | 'install' }
    | { name: 'done' }
    | { name: 'error'; message: string };

export default () => {
    const [info, setInfo] = useState<UpdateInfo>();
    const [step, setStep] = useState<Step>({ name: 'idle' });

    useEffect(() => {
        if (checked) return;
        checked = true;
        checkForUpdate(currentVersion)
            .then(found => {
                if (!found) return;
                if (localStorage.getItem(SKIPPED_KEY) === found.version) return;
                setInfo(found);
                setStep({ name: 'available' });
            })
            // Without a connection, or when GitHub does not answer, the app starts as usual.
            .catch(() => {});
    }, []);

    if (!info || step.name === 'idle') return null;
    const close = () => setStep({ name: 'idle' });

    const install = () => {
        setStep({ name: 'installing', percent: 0, phase: 'download' });
        installUpdate(info, getAppDir(), (percent, phase) =>
            setStep({ name: 'installing', percent, phase })
        )
            .then(() => setStep({ name: 'done' }))
            .catch(e =>
                setStep({ name: 'error', message: (e as Error).message })
            );
    };

    if (step.name === 'installing') {
        const percent = Math.round(step.percent);
        return (
            <GenericDialog
                isVisible
                showSpinner
                title={`Updating ATCMDer to ${info.version}`}
                footer={null}
            >
                <div>
                    {step.phase === 'download' ? 'Downloading' : 'Installing'}…{' '}
                    {percent}%
                </div>
                <div
                    className="atcmder-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                >
                    <div
                        className="atcmder-progress-bar"
                        style={{ width: `${percent}%` }}
                    />
                </div>
            </GenericDialog>
        );
    }

    if (step.name === 'done')
        return (
            <GenericDialog
                isVisible
                headerIcon="check-circle"
                title="ATCMDer is updated"
                footer={<DialogButton onClick={close}>Close</DialogButton>}
            >
                Version {info.version} is installed. Restart nRF Connect for
                Desktop to use it.
            </GenericDialog>
        );

    if (step.name === 'error')
        return (
            <GenericDialog
                isVisible
                headerIcon="alert"
                title="The update failed"
                footer={<DialogButton onClick={close}>Close</DialogButton>}
            >
                {step.message}
                <br />
                The installed version {currentVersion} is unchanged.
            </GenericDialog>
        );

    return (
        <GenericDialog
            isVisible
            headerIcon="update"
            title="Update available"
            footer={
                <>
                    <DialogButton variant="primary" onClick={install}>
                        Update
                    </DialogButton>
                    <DialogButton onClick={close}>Later</DialogButton>
                    <DialogButton
                        onClick={() => {
                            localStorage.setItem(SKIPPED_KEY, info.version);
                            close();
                        }}
                    >
                        Skip this version
                    </DialogButton>
                </>
            }
        >
            <p>
                ATCMDer {info.version} is available (installed: {currentVersion}
                ). Do you want to update now?
            </p>
            {info.notes && (
                <div className="atcmder-update-notes">{info.notes}</div>
            )}
        </GenericDialog>
    );
};
