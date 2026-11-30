/**
 * Minimal reader of legacy Excel workbooks (`.xls`: Excel 97–2003, BIFF8 in an OLE2 compound
 * file), for the open-data lists still published that way (the Croatian insurer's pharmacies and
 * hospital directory). Like the XLSX reader (`./xlsx.ts`), it reads the text of each cell and
 * nothing else: no formulas are evaluated (a formula's cached result is read), no styles, dates
 * or number formats; a number is written the way JavaScript writes it (`340534052`, `4.5`).
 *
 * The compound file (MS-CFB) is read from its header, its sector allocation table (with the
 * extra DIFAT sectors of a large file), its directory and its mini stream; the workbook stream
 * (`Workbook`) as BIFF8 records (MS-XLS): the sheets (`BOUNDSHEET`), the shared strings (`SST`,
 * with their `CONTINUE` records, where a string's characters may switch between one and two
 * bytes), and the cells (`LABELSST`, `LABEL`, `RSTRING`, `NUMBER`, `RK`, `MULRK`, `FORMULA` with
 * its `STRING`, `BOOLERR`). An encrypted workbook, a BIFF5 or older one, or a malformed file
 * throws: the import never guesses.
 *
 * `writeXls` writes the same subset, for test fixtures.
 */

export type XlsRow = {
	/** Row number, from 1. */
	rowNo: number;
	/** Cell texts by column, from column A; a missing cell is an empty string. */
	cells: string[];
};

export type XlsSheet = { name: string; offset: number };

const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
/** Above this, a sector number is a marker (end of chain, free, FAT or DIFAT sector), not a sector. */
const MAX_SECTOR = 0xfffffffa;

/** True when the bytes are an OLE2 compound file (a `.xls`, `.doc`…). */
export function isCompoundFile(data: Buffer): boolean {
	return data.length >= 512 && data.subarray(0, 8).equals(SIGNATURE);
}

/** The streams of a compound file, by name, and a reader of each. */
class CompoundFile {
	private readonly sectorSize: number;
	private readonly miniSectorSize: number;
	private readonly miniCutoff: number;
	private readonly fat: number[];
	private readonly miniFat: number[];
	private readonly entries: { name: string; type: number; start: number; size: number }[];
	private readonly miniStream: Buffer;

	constructor(private readonly data: Buffer) {
		if (!isCompoundFile(data)) throw new Error("not an OLE2 compound file");
		const sectorShift = data.readUInt16LE(30);
		const miniShift = data.readUInt16LE(32);
		if (sectorShift !== 9 && sectorShift !== 12) throw new Error("compound file: bad sector size");
		this.sectorSize = 1 << sectorShift;
		this.miniSectorSize = 1 << miniShift;
		this.miniCutoff = data.readUInt32LE(56);
		const fatSectors = data.readUInt32LE(44);
		// The FAT's own sectors: the header's 109 entries, then the DIFAT chain's.
		const fatList: number[] = [];
		for (let index = 0; index < 109 && fatList.length < fatSectors; index++) {
			fatList.push(data.readUInt32LE(76 + index * 4));
		}
		let difat = data.readUInt32LE(68);
		const perDifat = this.sectorSize / 4 - 1;
		for (let guard = 0; difat <= MAX_SECTOR && fatList.length < fatSectors; guard++) {
			if (guard > data.length / this.sectorSize) throw new Error("compound file: DIFAT loop");
			const sector = this.sector(difat);
			for (let index = 0; index < perDifat && fatList.length < fatSectors; index++) {
				fatList.push(sector.readUInt32LE(index * 4));
			}
			difat = sector.readUInt32LE(perDifat * 4);
		}
		this.fat = [];
		for (const sectorNo of fatList) {
			const sector = this.sector(sectorNo);
			for (let offset = 0; offset < sector.length; offset += 4) {
				this.fat.push(sector.readUInt32LE(offset));
			}
		}
		const miniFatStart = data.readUInt32LE(60);
		const miniFatBytes = miniFatStart <= MAX_SECTOR ? this.chain(miniFatStart) : Buffer.alloc(0);
		this.miniFat = [];
		for (let offset = 0; offset + 4 <= miniFatBytes.length; offset += 4) {
			this.miniFat.push(miniFatBytes.readUInt32LE(offset));
		}
		const directory = this.chain(data.readUInt32LE(48));
		this.entries = [];
		for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
			const nameBytes = Math.min(directory.readUInt16LE(offset + 64), 64);
			const name = directory
				.subarray(offset, offset + Math.max(0, nameBytes - 2))
				.toString("utf16le");
			this.entries.push({
				name,
				type: directory[offset + 66] ?? 0,
				start: directory.readUInt32LE(offset + 116),
				size: directory.readUInt32LE(offset + 120),
			});
		}
		const root = this.entries.find((entry) => entry.type === 5);
		if (!root) throw new Error("compound file: no root entry");
		this.miniStream =
			root.start <= MAX_SECTOR ? this.chain(root.start).subarray(0, root.size) : Buffer.alloc(0);
	}

	/** A sector's bytes (sector 0 follows the 512-byte header, or the 4,096-byte one). */
	private sector(index: number): Buffer {
		const start = (index + 1) * this.sectorSize;
		if (index > MAX_SECTOR || start + this.sectorSize > this.data.length) {
			throw new Error(`compound file: sector ${index} out of the file`);
		}
		return this.data.subarray(start, start + this.sectorSize);
	}

	/** The bytes of a chain of sectors, from its first sector to its end. */
	private chain(start: number): Buffer {
		const parts: Buffer[] = [];
		const seen = new Set<number>();
		for (let sector = start; sector !== END_OF_CHAIN; ) {
			if (sector === FREE_SECT || sector > MAX_SECTOR || seen.has(sector)) {
				throw new Error("compound file: broken sector chain");
			}
			seen.add(sector);
			parts.push(this.sector(sector));
			const next = this.fat[sector];
			if (next === undefined) throw new Error("compound file: sector past the FAT");
			sector = next;
		}
		return Buffer.concat(parts);
	}

	/** The bytes of a chain of mini sectors, in the root's mini stream. */
	private miniChain(start: number): Buffer {
		const parts: Buffer[] = [];
		const seen = new Set<number>();
		for (let sector = start; sector !== END_OF_CHAIN; ) {
			if (sector > MAX_SECTOR || seen.has(sector)) {
				throw new Error("compound file: broken mini sector chain");
			}
			seen.add(sector);
			const offset = sector * this.miniSectorSize;
			if (offset + this.miniSectorSize > this.miniStream.length) {
				throw new Error("compound file: mini sector out of the mini stream");
			}
			parts.push(this.miniStream.subarray(offset, offset + this.miniSectorSize));
			const next = this.miniFat[sector];
			if (next === undefined) throw new Error("compound file: mini sector past the mini FAT");
			sector = next;
		}
		return Buffer.concat(parts);
	}

	/** A stream by name (case ignored), or null. */
	stream(name: string): Buffer | null {
		const entry = this.entries.find(
			(item) => item.type === 2 && item.name.toLowerCase() === name.toLowerCase(),
		);
		if (!entry) return null;
		const bytes =
			entry.size < this.miniCutoff ? this.miniChain(entry.start) : this.chain(entry.start);
		if (bytes.length < entry.size) throw new Error(`compound file: stream ${name} is truncated`);
		return bytes.subarray(0, entry.size);
	}
}

/** A BIFF record: its type and its data, with the data of the `CONTINUE` records after it. */
type BiffRecord = { type: number; offset: number; data: Buffer; continues: Buffer[] };

const BOF = 0x0809;
const EOF = 0x000a;
const CONTINUE = 0x003c;
const FILEPASS = 0x002f;
const BOUNDSHEET = 0x0085;
const SST = 0x00fc;
const LABELSST = 0x00fd;
const LABEL = 0x0204;
const RSTRING = 0x00d6;
const NUMBER = 0x0203;
const RK = 0x027e;
const MULRK = 0x00bd;
const FORMULA = 0x0006;
const STRING = 0x0207;
const BOOLERR = 0x0205;

/** The records of a workbook stream from `offset`, each with its `CONTINUE` records. */
function* records(stream: Buffer, offset = 0): Generator<BiffRecord> {
	let position = offset;
	let current: BiffRecord | null = null;
	while (position + 4 <= stream.length) {
		const type = stream.readUInt16LE(position);
		const length = stream.readUInt16LE(position + 2);
		const start = position + 4;
		if (start + length > stream.length) throw new Error("workbook: a record runs past the stream");
		const data = stream.subarray(start, start + length);
		if (type === CONTINUE && current) {
			current.continues.push(data);
		} else {
			if (current) yield current;
			current = { type, offset: position, data, continues: [] };
		}
		position = start + length;
	}
	if (current) yield current;
}

/**
 * Reads bytes across a record and its `CONTINUE` records. A string's characters that cross into
 * a `CONTINUE` record start it with a byte saying whether they are one or two bytes wide.
 */
class Segments {
	private index = 0;
	private position = 0;

	constructor(private readonly parts: readonly Buffer[]) {}

	private get part(): Buffer | undefined {
		return this.parts[this.index];
	}

	private advance() {
		while (this.part && this.position >= this.part.length) {
			this.index++;
			this.position = 0;
		}
	}

	get done(): boolean {
		this.advance();
		return !this.part;
	}

	bytes(count: number): Buffer {
		const out = Buffer.alloc(count);
		let written = 0;
		while (written < count) {
			this.advance();
			const part = this.part;
			if (!part) throw new Error("workbook: a string runs past its record");
			const take = Math.min(count - written, part.length - this.position);
			part.copy(out, written, this.position, this.position + take);
			written += take;
			this.position += take;
		}
		return out;
	}

	u8 = () => this.bytes(1).readUInt8(0);
	u16 = () => this.bytes(2).readUInt16LE(0);
	u32 = () => this.bytes(4).readUInt32LE(0);

	skip(count: number) {
		this.bytes(count);
	}

	/** `count` characters, one or two bytes each, switching width at a `CONTINUE` boundary. */
	characters(count: number, wide: boolean): string {
		let text = "";
		let twoBytes = wide;
		let left = count;
		while (left > 0) {
			const part = this.part;
			if (!part || this.position >= part.length) {
				this.index++;
				this.position = 0;
				if (!this.part) throw new Error("workbook: a string runs past its record");
				// A continued string's characters start with their width.
				twoBytes = (this.u8() & 0x01) === 1;
				continue;
			}
			const width = twoBytes ? 2 : 1;
			const fit = Math.min(left, Math.floor((part.length - this.position) / width));
			if (fit === 0) throw new Error("workbook: a character is split across records");
			const slice = part.subarray(this.position, this.position + fit * width);
			text += twoBytes ? slice.toString("utf16le") : slice.toString("latin1");
			this.position += fit * width;
			left -= fit;
		}
		return text;
	}

	/** An `XLUnicodeRichExtendedString` (`SST`, `LABEL`): its text, without its runs and phonetics. */
	richString(lengthBytes: 1 | 2): string {
		const count = lengthBytes === 1 ? this.u8() : this.u16();
		const flags = this.u8();
		const runs = flags & 0x08 ? this.u16() : 0;
		const extra = flags & 0x04 ? this.u32() : 0;
		const text = this.characters(count, (flags & 0x01) === 1);
		if (runs) this.skip(runs * 4);
		if (extra) this.skip(extra);
		return text;
	}
}

/** The shared strings of an `SST` record and its `CONTINUE` records. */
function sharedStrings(record: BiffRecord): string[] {
	const reader = new Segments([record.data, ...record.continues]);
	reader.u32(); // total references
	const unique = reader.u32();
	const strings: string[] = [];
	for (let index = 0; index < unique; index++) strings.push(reader.richString(2));
	return strings;
}

/** A number the way the import writes cells (`340534052`, `4.5`), never in exponent form when whole. */
function numberText(value: number): string {
	if (!Number.isFinite(value)) return "";
	if (Number.isInteger(value) && Math.abs(value) < 1e21) return value.toFixed(0);
	return String(value);
}

/** An RK value (a compressed number: an integer, or the top of a double, maybe divided by 100). */
export function rkValue(rk: number): number {
	let value: number;
	if (rk & 0x02) {
		value = rk >> 2;
	} else {
		const bytes = Buffer.alloc(8);
		bytes.writeUInt32LE((rk & 0xfffffffc) >>> 0, 4);
		value = bytes.readDoubleLE(0);
	}
	return rk & 0x01 ? value / 100 : value;
}

type Workbook = { stream: Buffer; sheets: XlsSheet[]; strings: string[] };

/** The workbook globals: its sheets and shared strings. Throws on anything but a BIFF8 workbook. */
function workbookOf(data: Buffer): Workbook {
	const file = new CompoundFile(data);
	const stream = file.stream("Workbook");
	if (!stream) {
		throw new Error(
			file.stream("Book") ? "workbook: BIFF5 or older is not read" : "not an Excel workbook",
		);
	}
	const sheets: XlsSheet[] = [];
	let strings: string[] = [];
	let first = true;
	for (const record of records(stream)) {
		if (first) {
			if (record.type !== BOF || record.data.readUInt16LE(0) !== 0x0600) {
				throw new Error("workbook: not BIFF8");
			}
			first = false;
			continue;
		}
		if (record.type === FILEPASS) throw new Error("workbook: encrypted");
		if (record.type === BOUNDSHEET) {
			const offset = record.data.readUInt32LE(0);
			const kind = record.data[5];
			const reader = new Segments([record.data.subarray(6)]);
			const name = reader.richString(1);
			// Worksheets only (type 0), not charts or macro sheets.
			if (kind === 0) sheets.push({ name, offset });
		} else if (record.type === SST) {
			strings = sharedStrings(record);
		} else if (record.type === EOF) {
			break;
		}
	}
	if (first) throw new Error("workbook: empty");
	return { stream, sheets, strings };
}

/** The worksheets of a `.xls` workbook, in its order. */
export function xlsSheets(data: Buffer): XlsSheet[] {
	return workbookOf(data).sheets;
}

/**
 * The rows of a worksheet: the workbook's first, or the one named `sheet` (a name, or a test on
 * it). Rows come in order, each with its cells' texts from column A. Throws when the file is not
 * a BIFF8 workbook or has no such worksheet.
 */
export function xlsRows(data: Buffer, sheet?: string | ((name: string) => boolean)): XlsRow[] {
	const workbook = workbookOf(data);
	const wanted =
		sheet === undefined
			? workbook.sheets[0]
			: workbook.sheets.find((candidate) =>
					typeof sheet === "string" ? candidate.name === sheet : sheet(candidate.name),
				);
	if (!wanted) throw new Error(`not a workbook with the worksheet ${String(sheet ?? "")}`);
	const rows = new Map<number, string[]>();
	const set = (row: number, column: number, text: string) => {
		const cells = rows.get(row) ?? [];
		while (cells.length < column) cells.push("");
		cells[column] = text;
		rows.set(row, cells);
	};
	let pendingFormula: { row: number; column: number } | null = null;
	let started = false;
	for (const record of records(workbook.stream, wanted.offset)) {
		const data = record.data;
		if (!started) {
			if (record.type !== BOF) throw new Error("workbook: a sheet does not start with BOF");
			started = true;
			continue;
		}
		if (record.type === EOF) break;
		if (record.type === STRING && pendingFormula) {
			const reader = new Segments([data, ...record.continues]);
			set(pendingFormula.row, pendingFormula.column, reader.richString(2));
			pendingFormula = null;
			continue;
		}
		pendingFormula = null;
		if (data.length < 6) continue;
		const row = data.readUInt16LE(0);
		const column = data.readUInt16LE(2);
		switch (record.type) {
			case LABELSST: {
				const index = data.readUInt32LE(6);
				const text = workbook.strings[index];
				if (text === undefined) throw new Error(`workbook: no shared string ${index}`);
				set(row, column, text);
				break;
			}
			case LABEL:
			case RSTRING:
				set(row, column, new Segments([data.subarray(6), ...record.continues]).richString(2));
				break;
			case NUMBER:
				set(row, column, numberText(data.readDoubleLE(6)));
				break;
			case RK:
				set(row, column, numberText(rkValue(data.readUInt32LE(6))));
				break;
			case MULRK: {
				const last = data.readUInt16LE(data.length - 2);
				for (let index = 0; index <= last - column; index++) {
					const at = 4 + index * 6;
					set(row, column + index, numberText(rkValue(data.readUInt32LE(at + 2))));
				}
				break;
			}
			case FORMULA: {
				// The cached result: a number, else (0xFFFF in its last two bytes) a string in the next
				// STRING record, a boolean, an error or nothing.
				if (data.readUInt16LE(12) !== 0xffff) {
					set(row, column, numberText(data.readDoubleLE(6)));
				} else if (data[6] === 0) {
					pendingFormula = { row, column };
				} else if (data[6] === 1) {
					set(row, column, data[8] ? "TRUE" : "FALSE");
				}
				break;
			}
			case BOOLERR:
				if (data[7] === 0) set(row, column, data[6] ? "TRUE" : "FALSE");
				break;
			default:
				break;
		}
	}
	return [...rows.entries()]
		.sort(([a], [b]) => a - b)
		.map(([row, cells]) => ({ rowNo: row + 1, cells }));
}

// ---------------------------------------------------------------------------
// Writer (fixtures and tests only)
// ---------------------------------------------------------------------------

const record = (type: number, data: Buffer) => {
	const head = Buffer.alloc(4);
	head.writeUInt16LE(type, 0);
	head.writeUInt16LE(data.length, 2);
	return Buffer.concat([head, data]);
};

/** A string as BIFF8 writes it: one byte per character when it can, two otherwise. */
const encode = (text: string) => {
	const wide = [...text].some((char) => (char.codePointAt(0) ?? 0) > 0xff);
	return { wide, bytes: Buffer.from(text, wide ? "utf16le" : "latin1") };
};

/**
 * The `SST` record and its `CONTINUE` records, at most `limit` bytes each: a string crossing a
 * record boundary goes on in the next with its width byte, as Excel writes it.
 */
function sstRecords(strings: readonly string[], limit: number): Buffer {
	const chunks: Buffer[] = [];
	let current: number[] = [];
	const head = Buffer.alloc(8);
	head.writeUInt32LE(strings.length, 0);
	head.writeUInt32LE(strings.length, 4);
	current.push(...head);
	const flush = () => {
		chunks.push(Buffer.from(current));
		current = [];
	};
	for (const text of strings) {
		const { wide, bytes } = encode(text);
		// A string's header never splits: it starts a new record when it does not fit.
		if (current.length + 3 > limit) flush();
		const header = Buffer.alloc(3);
		header.writeUInt16LE(text.length, 0);
		header.writeUInt8(wide ? 1 : 0, 2);
		current.push(...header);
		const width = wide ? 2 : 1;
		for (let offset = 0; offset < bytes.length; offset += width) {
			if (current.length + width > limit) {
				flush();
				current.push(wide ? 1 : 0);
			}
			current.push(...bytes.subarray(offset, offset + width));
		}
	}
	flush();
	return Buffer.concat(chunks.map((chunk, index) => record(index === 0 ? SST : CONTINUE, chunk)));
}

/** A cell for `writeXls`: a text (a shared string), a number, or a formula's cached text. */
export type XlsCell = string | number | { formula: string } | null;

/**
 * A BIFF8 workbook in a compound file, its sheets in order: texts as shared strings (the `SST`
 * split into `CONTINUE` records of `sstLimit` bytes), whole numbers that fit as `RK` (several in
 * a row as `MULRK`), the others as `NUMBER`, a formula's text result as `FORMULA` and `STRING`.
 * `mini` keeps a small workbook in the compound file's mini stream, as Excel does below 4,096
 * bytes. Fixtures and tests only.
 */
export function writeXls(
	sheets: readonly { name: string; rows: readonly (readonly XlsCell[])[] }[],
	{ sstLimit = 8224, mini = false }: { sstLimit?: number; mini?: boolean } = {},
): Buffer {
	const strings: string[] = [];
	const indexOf = new Map<string, number>();
	const stringIndex = (text: string) => {
		let index = indexOf.get(text);
		if (index === undefined) {
			index = strings.length;
			strings.push(text);
			indexOf.set(text, index);
		}
		return index;
	};
	const sheetStreams = sheets.map(({ rows }) => {
		const parts: Buffer[] = [];
		const bof = Buffer.alloc(16);
		bof.writeUInt16LE(0x0600, 0);
		bof.writeUInt16LE(0x0010, 2);
		parts.push(record(BOF, bof));
		for (const [rowIndex, cells] of rows.entries()) {
			for (let column = 0; column < cells.length; column++) {
				const cell = cells[column];
				if (cell === null || cell === undefined || cell === "") continue;
				const head = Buffer.alloc(6);
				head.writeUInt16LE(rowIndex, 0);
				head.writeUInt16LE(column, 2);
				head.writeUInt16LE(15, 4);
				if (typeof cell === "string") {
					const index = Buffer.alloc(4);
					index.writeUInt32LE(stringIndex(cell), 0);
					parts.push(record(LABELSST, Buffer.concat([head, index])));
				} else if (typeof cell === "number") {
					// Whole numbers in a run of whole numbers: one MULRK.
					const run: number[] = [];
					for (let next = column; next < cells.length; next++) {
						const value = cells[next];
						if (
							typeof value !== "number" ||
							!Number.isInteger(value) ||
							Math.abs(value) >= 2 ** 29
						) {
							break;
						}
						run.push(value);
					}
					if (run.length > 1) {
						const body = Buffer.alloc(4 + run.length * 6 + 2);
						body.writeUInt16LE(rowIndex, 0);
						body.writeUInt16LE(column, 2);
						for (const [index, value] of run.entries()) {
							body.writeUInt16LE(15, 4 + index * 6);
							body.writeInt32LE((value << 2) | 0x02, 4 + index * 6 + 2);
						}
						body.writeUInt16LE(column + run.length - 1, body.length - 2);
						parts.push(record(MULRK, body));
						column += run.length - 1;
					} else if (run.length === 1) {
						const body = Buffer.alloc(4);
						body.writeInt32LE(((cell as number) << 2) | 0x02, 0);
						parts.push(record(RK, Buffer.concat([head, body])));
					} else {
						const body = Buffer.alloc(8);
						body.writeDoubleLE(cell, 0);
						parts.push(record(NUMBER, Buffer.concat([head, body])));
					}
				} else {
					const result = Buffer.alloc(8, 0);
					result.writeUInt16LE(0xffff, 6);
					parts.push(record(FORMULA, Buffer.concat([head, result, Buffer.alloc(6)])));
					const { wide, bytes } = encode(cell.formula);
					const body = Buffer.alloc(3);
					body.writeUInt16LE(cell.formula.length, 0);
					body.writeUInt8(wide ? 1 : 0, 2);
					parts.push(record(STRING, Buffer.concat([body, bytes])));
				}
			}
		}
		parts.push(record(EOF, Buffer.alloc(0)));
		return Buffer.concat(parts);
	});
	const globalsBof = Buffer.alloc(16);
	globalsBof.writeUInt16LE(0x0600, 0);
	globalsBof.writeUInt16LE(0x0005, 2);
	const boundsheet = (name: string, offset: number) => {
		const { wide, bytes } = encode(name);
		const body = Buffer.alloc(8);
		body.writeUInt32LE(offset, 0);
		body.writeUInt8(name.length, 6);
		body.writeUInt8(wide ? 1 : 0, 7);
		return record(BOUNDSHEET, Buffer.concat([body, bytes]));
	};
	const sst = sstRecords(strings, sstLimit);
	const size = (offsets: number[]) =>
		record(BOF, globalsBof).length +
		sheets.reduce(
			(sum, sheet, index) => sum + boundsheet(sheet.name, offsets[index] ?? 0).length,
			0,
		) +
		sst.length +
		4;
	// The sheets follow the globals: their offsets depend on the globals' size only.
	let offsets = sheets.map(() => 0);
	const globalsSize = size(offsets);
	let position = globalsSize;
	offsets = sheetStreams.map((stream) => {
		const offset = position;
		position += stream.length;
		return offset;
	});
	const workbook = Buffer.concat([
		record(BOF, globalsBof),
		...sheets.map((sheet, index) => boundsheet(sheet.name, offsets[index] ?? 0)),
		sst,
		record(EOF, Buffer.alloc(0)),
		...sheetStreams,
	]);
	return compoundFile(workbook, mini);
}

/** A compound file (version 3, 512-byte sectors) holding one stream, `Workbook`. */
function compoundFile(stream: Buffer, mini: boolean): Buffer {
	const sectorSize = 512;
	const useMini = mini && stream.length < 4096;
	const content = useMini
		? stream
		: stream.length < 4096
			? Buffer.concat([stream, Buffer.alloc(4096 - stream.length)])
			: stream;
	const sectorsOf = (bytes: number) => Math.ceil(bytes / sectorSize);
	const pad = (buffer: Buffer, size: number) =>
		Buffer.concat([buffer, Buffer.alloc(size * sectorSize - buffer.length)]);
	// Layout: [FAT sectors][directory][mini FAT][stream or mini stream].
	const miniSectors = useMini ? Math.ceil(content.length / 64) : 0;
	const miniStreamBytes = miniSectors * 64;
	const dataSectors = useMini ? sectorsOf(miniStreamBytes) : sectorsOf(content.length);
	const miniFatSectors = useMini ? sectorsOf(miniSectors * 4) : 0;
	const directorySectors = 1;
	let fatSectors = 1;
	while (fatSectors * 128 < fatSectors + directorySectors + miniFatSectors + dataSectors)
		fatSectors++;
	const total = fatSectors + directorySectors + miniFatSectors + dataSectors;
	const fat = Buffer.alloc(fatSectors * sectorSize, 0xff);
	let next = 0;
	for (let index = 0; index < fatSectors; index++) fat.writeUInt32LE(0xfffffffd, next++ * 4);
	const chainOf = (count: number) => {
		const start = next;
		for (let index = 0; index < count; index++) {
			fat.writeUInt32LE(index === count - 1 ? END_OF_CHAIN : next + 1, next * 4);
			next++;
		}
		return start;
	};
	const directoryStart = chainOf(directorySectors);
	const miniFatStart = useMini ? chainOf(miniFatSectors) : END_OF_CHAIN;
	const dataStart = chainOf(dataSectors);
	if (next !== total) throw new Error("writeXls: layout");
	const entry = (name: string, type: number, start: number, size: number, child: number) => {
		const out = Buffer.alloc(128);
		const nameBytes = Buffer.from(`${name}\u0000`, "utf16le");
		nameBytes.copy(out, 0);
		out.writeUInt16LE(nameBytes.length, 64);
		out.writeUInt8(type, 66);
		out.writeUInt8(1, 67);
		out.writeUInt32LE(0xffffffff, 68);
		out.writeUInt32LE(0xffffffff, 72);
		out.writeUInt32LE(child, 76);
		out.writeUInt32LE(start, 116);
		out.writeUInt32LE(size, 120);
		return out;
	};
	const directory = pad(
		Buffer.concat([
			entry("Root Entry", 5, useMini ? dataStart : END_OF_CHAIN, useMini ? miniStreamBytes : 0, 1),
			entry(
				"Workbook",
				2,
				useMini ? 0 : dataStart,
				stream.length < 4096 && !useMini ? 4096 : stream.length,
				0xffffffff,
			),
		]),
		directorySectors,
	);
	const miniFat = Buffer.alloc(miniFatSectors * sectorSize, 0xff);
	for (let index = 0; index < miniSectors; index++) {
		miniFat.writeUInt32LE(index === miniSectors - 1 ? END_OF_CHAIN : index + 1, index * 4);
	}
	const header = Buffer.alloc(512);
	SIGNATURE.copy(header, 0);
	header.writeUInt16LE(0x003e, 24);
	header.writeUInt16LE(0x0003, 26);
	header.writeUInt16LE(0xfffe, 28);
	header.writeUInt16LE(9, 30);
	header.writeUInt16LE(6, 32);
	header.writeUInt32LE(fatSectors, 44);
	header.writeUInt32LE(directoryStart, 48);
	header.writeUInt32LE(4096, 56);
	header.writeUInt32LE(miniFatStart, 60);
	header.writeUInt32LE(miniFatSectors, 64);
	header.writeUInt32LE(END_OF_CHAIN, 68);
	header.writeUInt32LE(0, 72);
	for (let index = 0; index < 109; index++) {
		header.writeUInt32LE(index < fatSectors ? index : FREE_SECT, 76 + index * 4);
	}
	const data = useMini
		? pad(Buffer.concat([content, Buffer.alloc(miniStreamBytes - content.length)]), dataSectors)
		: pad(content, dataSectors);
	return Buffer.concat([header, fat, directory, miniFat, data]);
}
