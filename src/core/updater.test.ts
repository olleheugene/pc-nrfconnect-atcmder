/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { PassThrough } from 'stream';
import zlib from 'zlib';

import {
    checkForUpdate,
    compareVersions,
    installUpdate,
    releaseNotesText,
    tarFiles,
} from './updater';

const tarEntry = (name: string, content: string) => {
    const header = Buffer.alloc(512);
    header.write(name, 0);
    header.write('0000644\0', 100);
    header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write('0', 156);
    const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
    body.write(content);
    return Buffer.concat([header, body]);
};
const makeTgz = (files: Record<string, string>) =>
    zlib.gzipSync(
        Buffer.concat([
            ...Object.entries(files).map(([n, c]) => tarEntry(n, c)),
            Buffer.alloc(1024),
        ])
    );

// Answers https.get with the given bodies, by URL.
const serve = (routes: Record<string, Buffer | string>) =>
    jest.spyOn(https, 'get').mockImplementation(((
        url: string,
        _o: unknown,
        cb: (res: PassThrough) => void
    ) => {
        const body = routes[url];
        const res = Object.assign(new PassThrough(), {
            statusCode: body === undefined ? 404 : 200,
            headers: { 'content-length': String(body?.length ?? 0) },
        });
        setTimeout(() => {
            cb(res);
            res.end(body);
        }, 0);
        return { on: () => {} };
    }) as never);

afterEach(() => jest.restoreAllMocks());

describe('compareVersions', () => {
    it('compares numerically', () => {
        expect(compareVersions('1.2.10', '1.2.9')).toBeGreaterThan(0);
        expect(compareVersions('v1.3.0', '1.2.9')).toBeGreaterThan(0);
        expect(compareVersions('1.2.4', '1.2.4')).toBe(0);
        expect(compareVersions('1.2.3', '1.2.4')).toBeLessThan(0);
        expect(compareVersions('2', '1.9.9')).toBeGreaterThan(0);
    });
});

describe('releaseNotesText', () => {
    it('turns Markdown into plain text', () => {
        expect(
            releaseNotesText(
                '## 1.2.5\r\n\r\n-   **Bold** [link](http://x)\r\n* `code`'
            )
        ).toBe('1.2.5\n\n• Bold link\n• code');
        expect(releaseNotesText(null)).toBe('');
        expect(releaseNotesText('x'.repeat(2000))).toHaveLength(1501);
    });
});

describe('tarFiles', () => {
    it('lists the files without the first path component', () => {
        const tar = zlib.gunzipSync(
            makeTgz({ 'package/a.txt': 'A', 'package/dist/b.js': 'BB' })
        );
        expect(tarFiles(tar).map(f => [f.name, f.data.toString()])).toEqual([
            ['a.txt', 'A'],
            ['dist/b.js', 'BB'],
        ]);
    });
});

describe('checkForUpdate / installUpdate', () => {
    const api =
        'https://api.github.com/repos/olleheugene/pc-nrfconnect-atcmder/releases/latest';
    const release = (tag: string) =>
        JSON.stringify({
            tag_name: tag,
            body: '- new thing',
            html_url: 'https://github.com/x/y/releases/tag/' + tag,
            assets: [
                {
                    name: `pc-nrfconnect-atcmder-${tag.slice(1)}.tgz`,
                    size: 100,
                    browser_download_url: 'https://example.test/app.tgz',
                },
            ],
        });

    it('finds a newer release, and none when up to date', async () => {
        serve({ [api]: release('v1.2.5') });
        expect(await checkForUpdate('1.2.4')).toMatchObject({
            version: '1.2.5',
            notes: '• new thing',
            assetUrl: 'https://example.test/app.tgz',
        });
        expect(await checkForUpdate('1.2.5')).toBeNull();
    });

    it('replaces the app and reports one rising progress', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atcmder-upd-'));
        const app = path.join(dir, 'app');
        fs.mkdirSync(app);
        fs.writeFileSync(path.join(app, 'old.txt'), 'old');
        serve({
            'https://example.test/app.tgz': makeTgz({
                'package/package.json': '{"version":"1.2.5"}',
                'package/dist/bundle.js': 'new',
            }),
        });
        const seen: number[] = [];
        await installUpdate(
            {
                version: '1.2.5',
                notes: '',
                assetUrl: 'https://example.test/app.tgz',
                assetSize: 0,
                pageUrl: '',
            },
            `${app}${path.sep}`,
            p => seen.push(p)
        );
        expect(fs.readdirSync(app).sort()).toEqual(['dist', 'package.json']);
        expect(fs.readFileSync(path.join(app, 'dist/bundle.js'), 'utf8')).toBe(
            'new'
        );
        expect(fs.readdirSync(dir)).toEqual(['app']);
        expect(seen[0]).toBe(0);
        expect(seen[seen.length - 1]).toBe(100);
        expect(seen).toEqual([...seen].sort((a, b) => a - b));
    });

    it('leaves the app alone when the download fails', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atcmder-upd-'));
        const app = path.join(dir, 'app');
        fs.mkdirSync(app);
        fs.writeFileSync(path.join(app, 'old.txt'), 'old');
        serve({});
        await expect(
            installUpdate(
                {
                    version: '1.2.5',
                    notes: '',
                    assetUrl: 'https://example.test/none',
                    assetSize: 0,
                    pageUrl: '',
                },
                app,
                () => {}
            )
        ).rejects.toThrow(/HTTP 404/);
        expect(fs.readdirSync(app)).toEqual(['old.txt']);
    });
});
