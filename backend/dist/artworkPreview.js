"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.artworkPreview = artworkPreview;
const node_path_1 = __importDefault(require("node:path"));
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const promises_1 = require("node:fs/promises");
const run = (0, node_util_1.promisify)(node_child_process_1.execFile);
const formats = { '.psd': 'PSD', '.png': 'PNG', '.jpg': 'JPEG', '.jpeg': 'JPEG', '.webp': 'WEBP', '.tif': 'TIFF', '.tiff': 'TIFF', '.bmp': 'BMP', '.gif': 'GIF' };
const pending = new Map();
const options = { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 };
const limits = ['-limit', 'memory', '512MiB', '-limit', 'map', '1GiB', '-limit', 'disk', '4GiB', '-limit', 'thread', '2', '-limit', 'time', '90'];
const exists = async (file) => (0, promises_1.stat)(file).then(s => s.isFile() && s.size > 0).catch(() => false);
async function validatePng(file) {
    const h = await (0, promises_1.open)(file, 'r');
    try {
        const b = Buffer.alloc(8);
        await h.read(b, 0, 8, 0);
        if (!b.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
            throw Error('Invalid PNG output');
    }
    finally {
        await h.close();
    }
}
async function artworkPreview(storage, stored, original) {
    if (!/^[a-f0-9-]{36}$/.test(stored))
        throw Error('Invalid file reference');
    const ext = node_path_1.default.extname(original).toLowerCase();
    const vector = ext === '.cdr' || ext === '.ai';
    const format = formats[ext];
    if (!format && !vector)
        throw Error('Automatic preview unavailable for this format. Download the original.');
    const source = node_path_1.default.resolve(storage, stored);
    const info = await (0, promises_1.stat)(source);
    if (!info.isFile() || !info.size || info.size > 100 * 1024 * 1024)
        throw Error('Invalid source file');
    const folder = node_path_1.default.resolve(storage, 'previews');
    await (0, promises_1.mkdir)(folder, { recursive: true });
    const target = node_path_1.default.join(folder, stored + '-smart-v3.png');
    if (await exists(target))
        return target;
    const existing = pending.get(target);
    if (existing)
        return existing;
    if (pending.size >= 1)
        throw Error('Preview engine busy. Try again shortly.');
    const task = (async () => {
        const work = await (0, promises_1.mkdtemp)(node_path_1.default.join(folder, 'hd-'));
        try {
            const temp = node_path_1.default.join(work, 'output.png');
            let input = format + ':' + source + '[0]';
            if (vector) {
                const local = node_path_1.default.join(work, 'artwork' + ext);
                const raster = node_path_1.default.join(work, 'render.png');
                await (0, promises_1.copyFile)(source, local);
                const inkscape = process.env.INKSCAPE_PATH || (process.platform === 'win32' ? 'C:\\Program Files\\Inkscape\\bin\\inkscape.com' : 'inkscape');
                try {
                    // Use batch mode and isolated working directory.
                    const result = await run(inkscape, ['--batch-process', '--export-type=png', '--export-area-drawing', '--export-width=1920', '--export-filename=render.png', local], { ...options, cwd: work });
                    console.info('[Vector preview]', { extension: ext, stdout: result.stdout.slice(0, 4000), stderr: result.stderr.slice(0, 4000), outputs: await (0, promises_1.readdir)(work) });
                    if (!await exists(raster))
                        throw Error('Inkscape did not generate render.png');
                    await validatePng(raster);
                }
                catch (e) {
                    console.error('[Vector preview failed]', { extension: ext, code: e?.code, message: e?.message, stdout: String(e?.stdout || '').slice(0, 4000), stderr: String(e?.stderr || '').slice(0, 4000) });
                    throw Error('High-resolution vector import failed. See backend terminal for conversion details. Use the original artwork for verification.');
                }
                input = 'PNG:' + raster + '[0]';
            }
            try {
                await run(process.env.MAGICK_PATH || 'magick', [...limits, ...(ext === '.psd' ? ['-define', 'psd:alpha-unblend=off', '-define', 'psd:read-layers=false'] : []), input, '-auto-orient', '-colorspace', 'sRGB', '-background', 'white', '-alpha', 'remove', '-alpha', 'off', '-resize', '1920x1920>', '-strip', 'PNG:' + temp], options);
            }
            catch (e) {
                console.error('[HD preview]', String(e?.stderr || e?.message || '').slice(0, 4000));
                throw Error(e?.code === 'ENOENT' ? 'ImageMagick is not available on the backend PATH.' : 'Preview conversion failed. Large artwork may exceed rendering limits. Download the original or upload a PDF preview.');
            }
            await validatePng(temp);
            await (0, promises_1.rename)(temp, target);
            return target;
        }
        finally {
            await (0, promises_1.rm)(work, { recursive: true, force: true }).catch(() => { });
        }
    })();
    pending.set(target, task);
    try {
        return await task;
    }
    finally {
        pending.delete(target);
    }
}
