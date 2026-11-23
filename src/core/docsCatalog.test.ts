/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import { entriesFromToc, groupName } from './docsCatalog';

const forms = (...names: string[]) =>
    names.map(n => ({ title: `${n} command` }));

describe('entriesFromToc', () => {
    const toc = [
        {
            title: 'nRF91x1 Cellular AT Commands',
            children: [
                {
                    title: 'AT command syntax',
                    children: [{ title: 'Set command <CMD>[=...]' }],
                },
                {
                    title: 'General',
                    children: [
                        {
                            title: 'Functional mode +CFUN',
                            children: forms('Set', 'Read', 'Test'),
                        },
                        {
                            title: 'Factory reset %XFACTORYRESET',
                            children: forms('Set'),
                        },
                        {
                            title: 'Test only %TESTONLY',
                            children: forms('Test'),
                        },
                    ],
                },
            ],
        },
    ];

    it('makes one entry per command, preferring the read form', () => {
        const entries = entriesFromToc(toc);
        expect(entries.map(e => e.text)).toEqual([
            'AT+CFUN?',
            'AT%XFACTORYRESET=',
            'AT%TESTONLY=?',
        ]);
        expect(entries[0].description).toBe('Functional mode');
        // The section is the group of the command.
        expect(entries.every(e => e.category === 'General')).toBe(true);
    });
});

describe('groupName', () => {
    it('shortens the section names', () => {
        expect(groupName('SMS commands')).toBe('SMS');
        expect(groupName('General')).toBe('General');
        expect(groupName('SiP pin configuration')).toBe('SiP pins');
        expect(
            groupName('Mobile termination control and status commands')
        ).toBe('MT control & status');
    });
});
