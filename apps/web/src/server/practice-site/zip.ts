import { crc32 } from "node:zlib";

export interface ZipEntry {
	/** Plain ASCII, `/` between folders. */
	name: string;
	content: Uint8Array;
}

/** 1 January 1980, the first day a ZIP can hold: the same files always give the same archive. */
const DOS_DATE = 0x0021;
/** Version 2.0 of the format, on Unix. */
const VERSION = 20;
const UNIX = 3 << 8;
/** A regular file everybody can read, in the high half of the external attributes. */
const FILE_MODE = (0o100644 << 16) >>> 0;

/**
 * A ZIP archive whose entries are stored, not compressed: a site weighs a few hundred kilobytes,
 * mostly of already compressed images and fonts, and this is the whole format such an archive
 * needs (APPNOTE.TXT 4.3), without a dependency. Deterministic: no clock, no random name.
 */
export function storedZip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
	const locals: Buffer[] = [];
	const directory: Buffer[] = [];
	let offset = 0;
	for (const { name, content } of entries) {
		// Every part starts with a letter or a digit: `..` would leave the folder it is extracted in.
		if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(name)) {
			throw new Error(`Invalid ZIP entry name: ${name}`);
		}
		const path = Buffer.from(name, "ascii");
		// The fields both headers share: flags, method (0: stored), time, date, CRC, two sizes, lengths.
		const common = Buffer.alloc(24);
		common.writeUInt16LE(DOS_DATE, 6);
		common.writeUInt32LE(crc32(content), 8);
		common.writeUInt32LE(content.byteLength, 12);
		common.writeUInt32LE(content.byteLength, 16);
		common.writeUInt16LE(path.length, 20);

		const local = Buffer.alloc(6);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(VERSION, 4);
		locals.push(local, common, path, Buffer.from(content));

		const before = Buffer.alloc(8);
		before.writeUInt32LE(0x02014b50, 0);
		before.writeUInt16LE(UNIX | VERSION, 4);
		before.writeUInt16LE(VERSION, 6);
		const after = Buffer.alloc(14);
		after.writeUInt32LE(FILE_MODE, 6);
		after.writeUInt32LE(offset, 10);
		directory.push(before, common, after, path);

		offset += local.length + common.length + path.length + content.byteLength;
	}
	const size = directory.reduce((total, part) => total + part.length, 0);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(size, 12);
	end.writeUInt32LE(offset, 16);
	return new Uint8Array(Buffer.concat([...locals, ...directory, end]));
}
