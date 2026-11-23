/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import {
    AT_COMMANDS,
    CATEGORIES,
    commandsFor,
    familyFromBoard,
    parseCustomCommands,
} from './atCatalog';

describe('AT catalog', () => {
    it('knows the nRF91 boards', () => {
        expect(familyFromBoard('PCA10090')).toBe('nrf9160');
        expect(familyFromBoard('pca20035')).toBe('nrf9160');
        expect(familyFromBoard('PCA10153')).toBe('nrf91x1');
        expect(familyFromBoard('PCA10171')).toBe('nrf91x1');
        expect(familyFromBoard('PCA10232')).toBe('nrf93m1');
        expect(familyFromBoard('PCA10156')).toBeUndefined();
        expect(familyFromBoard(undefined)).toBeUndefined();
    });
    it('only uses known categories and starts every command with AT', () => {
        AT_COMMANDS.forEach(c => {
            expect(CATEGORIES).toContain(c.category);
            expect(c.text.startsWith('AT')).toBe(true);
        });
    });
    it('filters family specific commands', () => {
        expect(
            commandsFor('nrf91x1').some(c => c.text.startsWith('AT%MDMEV'))
        ).toBe(true);
        expect(
            commandsFor('nrf9160').some(c => c.text.startsWith('AT%MDMEV'))
        ).toBe(false);
        expect(
            commandsFor('nrf91x1').some(c => c.text.startsWith('AT%XRAI'))
        ).toBe(false);
    });
});

describe('parseCustomCommands', () => {
    it('reads text, yaml and json lists', () => {
        expect(
            parseCustomCommands('# c\nAT+A\tfirst\n\nAT+B', 'x.txt')
        ).toEqual([
            { text: 'AT+A', description: 'first' },
            { text: 'AT+B', description: '' },
        ]);
        expect(
            parseCustomCommands(
                '- AT+A\n- {text: AT+B, description: d}',
                'x.yaml'
            )
        ).toEqual([
            { text: 'AT+A', description: '' },
            { text: 'AT+B', description: 'd' },
        ]);
        expect(
            parseCustomCommands('{"commands":["AT"]}', 'x.json')
        ).toHaveLength(1);
        expect(() => parseCustomCommands('42', 'x.yaml')).toThrow();
    });
});

describe('custom commands with a group', () => {
    it('reads the group from yaml and txt', () => {
        expect(
            parseCustomCommands(
                '- text: AT%X\n  description: d\n  group: Mine\n',
                'a.yaml'
            )
        ).toEqual([{ text: 'AT%X', description: 'd', group: 'Mine' }]);
        expect(parseCustomCommands('AT%Y\tdesc\tMine\nAT%Z', 'a.txt')).toEqual([
            { text: 'AT%Y', description: 'desc', group: 'Mine' },
            { text: 'AT%Z', description: '' },
        ]);
    });
});

describe('Radio test commands', () => {
    it('are the list of the nRF5 Series only', () => {
        const nrf5 = commandsFor('nrf5');
        expect(nrf5.length).toBeGreaterThan(10);
        expect(
            nrf5.every(
                c =>
                    c.category === 'Radio test' ||
                    c.category === 'Wi-Fi Radio test'
            )
        ).toBe(true);
        expect(nrf5.some(c => c.category === 'Wi-Fi Radio test')).toBe(true);
        ['nrf9160', 'nrf91x1', 'nrf93m1'].forEach(f =>
            expect(
                commandsFor(f as 'nrf9160').some(
                    c =>
                        c.category === 'Radio test' ||
                        c.category === 'Wi-Fi Radio test'
                )
            ).toBe(false)
        );
    });
});
