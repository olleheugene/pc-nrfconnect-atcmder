/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * Updates from GitHub: the latest release is looked up, its package (the .tgz of `npm run package`) is
 * downloaded and unpacked over the installed app. Download and installation report one progress, so
 * that a single bar can show both.
 */
import fs from 'fs';
import https from 'https';
import path from 'path';
import zlib from 'zlib';

export const REPO = 'olleheugene/pc-nrfconnect-atcmder';
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 5;
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
// Share of the progress bar taken by the download, the rest is the installation.
const DOWNLOAD_SHARE = 0.7;

export interface UpdateInfo {
    version: string;
    notes: string;
    assetUrl: string;
    assetSize: number;
    pageUrl: string;
}

export type Progress = (percent: number, phase: 'download' | 'install') => void;

const parts = (v: string) =>
    v
        .trim()
        .replace(/^v/i, '')
        .split(/[.-]/)
        .slice(0, 3)
        .map(n => parseInt(n, 10) || 0);

/* Positive when `a` is newer than `b`. */
export const compareVersions = (a: string, b: string) => {
    const [pa, pb] = [parts(a), parts(b)];
    for (let i = 0; i < 3; i += 1) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d !== 0) return d;
    }
    return 0;
};

/* The release notes of GitHub (Markdown) as the plain, short text of the dialog. */
export const releaseNotesText = (body: string | null | undefined) => {
    const lines = (body ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(l =>
            l
                .replace(/^\s{0,3}#{1,6}\s*/, '')
                .replace(/^\s*[-*+]\s+/, '• ')
                .replace(/\*\*|__|`/g, '')
                .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
                .trimEnd()
        );
    const text = lines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return text.length > 1500 ? `${text.slice(0, 1500).trimEnd()}…` : text;
};

const request = (
    url: string,
    onResponse: (res: import('http').IncomingMessage) => void,
    onError: (e: Error) => void,
    redirects = MAX_REDIRECTS
) => {
    const req = https.get(
        url,
        {
            headers: {
                'User-Agent': 'pc-nrfconnect-atcmder',
                Accept: 'application/vnd.github+json, application/octet-stream',
            },
            timeout: TIMEOUT_MS,
        },
        res => {
            const { statusCode = 0, headers } = res;
            if (statusCode >= 300 && statusCode < 400 && headers.location) {
                res.resume();
                if (redirects <= 0) onError(new Error('Too many redirects'));
                else
                    request(
                        new URL(headers.location, url).toString(),
                        onResponse,
                        onError,
                        redirects - 1
                    );
                return;
            }
            if (statusCode !== 200) {
                res.resume();
                onError(new Error(`GitHub answered with HTTP ${statusCode}`));
                return;
            }
            onResponse(res);
        }
    );
    req.on('timeout', () => req.destroy(new Error('Connection timed out')));
    req.on('error', onError);
};

const getBuffer = (
    url: string,
    max: number,
    onBytes?: (n: number, total: number) => void
) =>
    new Promise<Buffer>((resolve, reject) => {
        request(
            url,
            res => {
                const total = Number(res.headers['content-length']) || 0;
                const chunks: Buffer[] = [];
                let size = 0;
                res.on('data', (c: Buffer) => {
                    size += c.length;
                    if (size > max) {
                        res.destroy(new Error('The download is too large'));
                        return;
                    }
                    chunks.push(c);
                    onBytes?.(size, total);
                });
                res.on('error', reject);
                res.on('end', () => resolve(Buffer.concat(chunks)));
            },
            reject
        );
    });

/* The latest release when it is newer than `current`, otherwise null. */
export const checkForUpdate = async (
    current: string
): Promise<UpdateInfo | null> => {
    const json = JSON.parse(
        (
            await getBuffer(
                `https://api.github.com/repos/${REPO}/releases/latest`,
                1024 * 1024
            )
        ).toString('utf8')
    );
    const version = String(json.tag_name ?? '').replace(/^v/i, '');
    if (!version || compareVersions(version, current) <= 0) return null;
    const asset = (json.assets ?? []).find((a: { name?: string }) =>
        /^pc-nrfconnect-atcmder-.*\.tgz$/.test(a.name ?? '')
    );
    if (!asset?.browser_download_url) return null;
    return {
        version,
        notes: releaseNotesText(json.body),
        assetUrl: asset.browser_download_url,
        assetSize: Number(asset.size) || 0,
        pageUrl: String(json.html_url ?? ''),
    };
};

interface TarFile {
    name: string;
    data: Buffer;
}

const field = (block: Buffer, from: number, to: number) =>
    block.toString('utf8', from, to).replace(/\0.*$/s, '');

/* The files of a tar archive. The first path component (`package/` of npm) is removed. */
export const tarFiles = (tar: Buffer): TarFile[] => {
    const files: TarFile[] = [];
    let longName: string | undefined;
    let offset = 0;
    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every(b => b === 0)) break;
        const size = parseInt(field(header, 124, 136).trim() || '0', 8);
        const type = String.fromCharCode(header[156] || 48);
        const prefix = field(header, 345, 500);
        let name = prefix
            ? `${prefix}/${field(header, 0, 100)}`
            : field(header, 0, 100);
        const data = tar.subarray(offset + 512, offset + 512 + size);
        offset += 512 + Math.ceil(size / 512) * 512;
        if (type === 'x') {
            const m = /\d+ path=([^\n]*)\n/.exec(data.toString('utf8'));
            if (m) longName = m[1];
        } else if (type === 'L') {
            longName = field(data, 0, data.length);
        } else if (type === '0') {
            if (longName) name = longName;
            longName = undefined;
            const rel = name.split('/').slice(1).join('/');
            if (rel) files.push({ name: rel, data });
        } else {
            longName = undefined;
        }
    }
    return files;
};

const writeFiles = (
    files: TarFile[],
    dir: string,
    onProgress: (f: number) => void
) => {
    const total = files.reduce((n, f) => n + f.data.length, 0) || 1;
    let done = 0;
    files.forEach(f => {
        const target = path.resolve(dir, f.name);
        if (!target.startsWith(path.resolve(dir) + path.sep))
            throw new Error(`Unsafe path in the package: ${f.name}`);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, f.data);
        done += f.data.length;
        onProgress(done / total);
    });
};

/*
 * Downloads the package of the release and replaces the app in `appDir` with it. The new files are
 * written next to the app first, so that a failed download or unpacking leaves the installed app alone.
 */
export const installUpdate = async (
    info: UpdateInfo,
    appDir: string,
    onProgress: Progress
) => {
    onProgress(0, 'download');
    const tgz = await getBuffer(
        info.assetUrl,
        MAX_PACKAGE_BYTES,
        (n, total) => {
            const size = total || info.assetSize;
            if (size)
                onProgress(
                    Math.min(1, n / size) * DOWNLOAD_SHARE * 100,
                    'download'
                );
        }
    );
    onProgress(DOWNLOAD_SHARE * 100, 'install');
    const files = tarFiles(zlib.gunzipSync(tgz));
    if (!files.some(f => f.name === 'package.json'))
        throw new Error('The downloaded package is not an app package');

    // getAppDir() ends with a slash; without removing it the siblings would be created inside the app.
    const dir = path.resolve(appDir);
    const stage = `${dir}.update-${Date.now()}`;
    const backup = `${dir}.old-${Date.now()}`;
    const install = (fraction: number) =>
        onProgress(
            (DOWNLOAD_SHARE + (1 - DOWNLOAD_SHARE) * fraction) * 100,
            'install'
        );
    try {
        writeFiles(files, stage, f => install(f * 0.9));
        fs.renameSync(dir, backup);
        try {
            fs.renameSync(stage, dir);
        } catch (e) {
            fs.renameSync(backup, dir);
            throw e;
        }
        install(0.95);
        fs.rmSync(backup, { recursive: true, force: true });
    } finally {
        fs.rmSync(stage, { recursive: true, force: true });
    }
    onProgress(100, 'install');
};
