// Packs dist/ into a zip for "Load unpacked" or the Chrome Web Store.
// No external zip tool needed; entries are sorted and timestamps fixed so
// the same build gives the same archive.
//
// Usage: node scripts/package.mjs [output.zip]
//   default output: rmp-checker-agent-<version>.zip next to package.json

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { verifyDist } from "./verify-dist.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(root, "dist");

function listFiles(dir) {
    return readdirSync(dir)
        .flatMap((name) => {
            const path = join(dir, name);
            return statSync(path).isDirectory() ? listFiles(path) : [path];
        })
        .sort();
}

// 1980-01-01 00:00, the earliest DOS timestamp.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

export function createZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const { name, data } of entries) {
        const nameBytes = Buffer.from(name, "utf8");
        const compressed = deflateRawSync(data, { level: 9 });
        const stored = compressed.length >= data.length;
        const body = stored ? data : compressed;
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4); // version needed
        local.writeUInt16LE(0x0800, 6); // UTF-8 names
        local.writeUInt16LE(stored ? 0 : 8, 8);
        local.writeUInt16LE(DOS_TIME, 10);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        local.writeUInt16LE(0, 28);
        locals.push(local, nameBytes, body);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4); // version made by
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(stored ? 0 : 8, 10);
        central.writeUInt16LE(DOS_TIME, 12);
        central.writeUInt16LE(DOS_DATE, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(body.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBytes);

        offset += local.length + nameBytes.length + body.length;
    }

    const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...locals, ...centrals, end]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const problems = verifyDist(distDir);
    if (problems.length > 0) {
        for (const problem of problems) console.error(`package: ${problem}`);
        process.exit(1);
    }

    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const output = resolve(
        process.cwd(),
        process.argv.slice(2).find((arg) => arg !== "--") ??
            join(root, `rmp-checker-agent-${version}.zip`),
    );
    const entries = listFiles(distDir).map((path) => ({
        name: relative(distDir, path).split(sep).join("/"),
        data: readFileSync(path),
    }));

    writeFileSync(output, createZip(entries));
    console.error(`package: ${entries.length} files -> ${output}`);
}
