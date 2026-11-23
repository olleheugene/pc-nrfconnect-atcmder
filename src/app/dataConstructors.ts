/*
 * Copyright (c) 2022 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/* From the Serial Terminal app: dropdown items for the serial settings, with "Default" = not set. */
import {
    type DropdownItem,
    type NumberDropdownItem,
} from '@nordicsemiconductor/pc-nrfconnect-shared';

export const getSelectedDropdownItem = (
    itemList: DropdownItem[],
    value: unknown,
    notFound?: DropdownItem
) => {
    let v = value;
    if (typeof v === 'boolean') v = v ? 'on' : 'off';
    if (v === undefined) return notFound ?? itemList[0];
    const result = itemList[itemList.findIndex(e => e.value === `${v}`)];
    return result === undefined ? notFound ?? itemList[0] : result;
};

export const convertToDropDownItems = <T>(
    data: T[],
    addAuto = true
): DropdownItem[] => {
    const mapped = data.map(v => ({ label: `${v}`, value: `${v}` }));
    return addAuto
        ? [{ label: 'Default', value: 'undefined' }, ...mapped]
        : mapped;
};

export const convertToNumberDropDownItems = (
    data: number[]
): NumberDropdownItem[] => data.map(v => ({ label: `${v}`, value: v }));
