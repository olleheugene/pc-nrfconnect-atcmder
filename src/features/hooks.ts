/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import { useDispatch, useSelector } from 'react-redux';
import { type AppDispatch } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { AtcmderState, selectAtcmder } from './atcmderSlice';

export const useAtcmder = () =>
    useSelector((s: Parameters<typeof selectAtcmder>[0]) =>
        selectAtcmder(s)
    ) as AtcmderState;

export const useAtcmderDispatch = () => useDispatch<AppDispatch>();
