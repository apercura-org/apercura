/**
 * Reading the attribute table (.dbf, dBASE III) and the geometries (.shp) of a
 * point shapefile, the format the Land Steiermark publishes its doctors list
 * in, or of a polygon shapefile, ISTAT's boundaries. Records of the two files
 * are in the same order.
 */

export type DbfField = { name: string; type: string; length: number };

export type DbfTable = { fields: DbfField[]; records: Record<string, string>[] };

/**
 * Parses a .dbf file. Text is decoded as UTF-8 (the `.cpg` of the source says
 * so), or as `encoding` for a file written in another one (Jura's, in
 * Windows-1252), and trimmed; deleted records are dropped. With `only`, the
 * other fields are never decoded (a holder's name the caller does not read).
 * Throws on a header that does not add up, so a truncated file never yields a
 * partial table.
 */
export function readDbf(
	data: Buffer,
	{
		encoding = "utf-8",
		only,
	}: {
		encoding?: "utf-8" | "windows-1250" | "windows-1252" | "windows-1257";
		only?: readonly string[];
	} = {},
): DbfTable {
	if (data.length < 33) throw new Error("DBF file too short");
	const count = data.readUInt32LE(4);
	const headerLength = data.readUInt16LE(8);
	const recordLength = data.readUInt16LE(10);
	const fields: DbfField[] = [];
	for (let offset = 32; offset < headerLength - 1 && data[offset] !== 0x0d; offset += 32) {
		const name = data.toString("latin1", offset, offset + 11).replace(/\0.*$/s, "");
		fields.push({
			name,
			type: String.fromCharCode(data[offset + 11] ?? 0),
			length: data[offset + 16] ?? 0,
		});
	}
	const width = 1 + fields.reduce((sum, field) => sum + field.length, 0);
	if (width !== recordLength)
		throw new Error(`DBF record length ${recordLength} ≠ fields ${width}`);
	if (headerLength + count * recordLength > data.length) {
		throw new Error(`DBF file truncated: ${count} records announced`);
	}
	const decoder = new TextDecoder(encoding, { fatal: true });
	const records: Record<string, string>[] = [];
	for (let index = 0; index < count; index++) {
		const start = headerLength + index * recordLength;
		if (data[start] === 0x2a) continue; // deleted
		const record: Record<string, string> = {};
		let offset = start + 1;
		for (const field of fields) {
			if (!only || only.includes(field.name)) {
				record[field.name] = decoder.decode(data.subarray(offset, offset + field.length)).trim();
			}
			offset += field.length;
		}
		records.push(record);
	}
	return { fields, records };
}

/** A point of a .shp file, or null for a record without geometry (null shape). */
export type ShpPoint = { x: number; y: number } | null;

/**
 * Parses the records of a point .shp file (shape type 1), or of a multipoint one
 * (type 8, Jura's institutions: one point per record, its first one read). A null
 * shape or a point at (0, 0) reads as null: the source has no location for that
 * record.
 */
export function readShpPoints(data: Buffer): ShpPoint[] {
	if (data.length < 100 || data.readInt32BE(0) !== 9994) throw new Error("Not a shapefile");
	const fileLength = data.readInt32BE(24) * 2;
	if (fileLength > data.length) throw new Error("Shapefile truncated");
	const shapeType = data.readInt32LE(32);
	if (shapeType !== 1 && shapeType !== 8 && shapeType !== 0) {
		throw new Error(`Shapefile of shape type ${shapeType}`);
	}
	const points: ShpPoint[] = [];
	let offset = 100;
	while (offset + 8 <= fileLength) {
		const contentLength = data.readInt32BE(offset + 4) * 2;
		const type = data.readInt32LE(offset + 8);
		if (type === 1) {
			const x = data.readDoubleLE(offset + 12);
			const y = data.readDoubleLE(offset + 20);
			points.push(x === 0 && y === 0 ? null : { x, y });
		} else if (type === 8) {
			// Bounding box (32 bytes), number of points, then the points.
			const count = data.readInt32LE(offset + 44);
			const x = count > 0 ? data.readDoubleLE(offset + 48) : 0;
			const y = count > 0 ? data.readDoubleLE(offset + 56) : 0;
			points.push(x === 0 && y === 0 ? null : { x, y });
		} else if (type === 0) {
			points.push(null);
		} else {
			throw new Error(`Shapefile record of shape type ${type}`);
		}
		offset += 8 + contentLength;
	}
	return points;
}

/**
 * Writes a .dbf of text fields: fixtures only. `encoding` names Node's encoding of the text, or
 * encodes it (a code page Node lacks, Windows-1250).
 */
export function writeDbf(
	fields: readonly DbfField[],
	records: readonly Record<string, string>[],
	{ encoding = "utf8" }: { encoding?: "utf8" | "latin1" | ((text: string) => Buffer) } = {},
) {
	const headerLength = 32 + fields.length * 32 + 1;
	const recordLength = 1 + fields.reduce((sum, field) => sum + field.length, 0);
	const data = Buffer.alloc(headerLength + records.length * recordLength + 1, 0x20);
	data.fill(0, 0, headerLength);
	data[0] = 0x03;
	data.writeUInt32LE(records.length, 4);
	data.writeUInt16LE(headerLength, 8);
	data.writeUInt16LE(recordLength, 10);
	fields.forEach((field, index) => {
		const offset = 32 + index * 32;
		data.write(field.name, offset, "latin1");
		data[offset + 11] = field.type.charCodeAt(0);
		data[offset + 16] = field.length;
	});
	data[headerLength - 1] = 0x0d;
	records.forEach((record, index) => {
		let offset = headerLength + index * recordLength + 1;
		for (const field of fields) {
			const text = record[field.name] ?? "";
			const value = (
				typeof encoding === "function" ? encoding(text) : Buffer.from(text, encoding)
			).subarray(0, field.length);
			value.copy(data, offset);
			offset += field.length;
		}
	});
	data[data.length - 1] = 0x1a;
	return data;
}

/** Writes a point .shp: fixtures only. */
export function writeShpPoints(points: readonly ShpPoint[]): Buffer {
	const records = points.map((point) => {
		const record = Buffer.alloc(point ? 28 : 12);
		record.writeInt32BE(0, 0);
		record.writeInt32BE(point ? 10 : 2, 4);
		record.writeInt32LE(point ? 1 : 0, 8);
		if (point) {
			record.writeDoubleLE(point.x, 12);
			record.writeDoubleLE(point.y, 20);
		}
		return record;
	});
	records.forEach((record, index) => {
		record.writeInt32BE(index + 1, 0);
	});
	const header = Buffer.alloc(100);
	const length = 100 + records.reduce((sum, record) => sum + record.length, 0);
	header.writeInt32BE(9994, 0);
	header.writeInt32BE(length / 2, 24);
	header.writeInt32LE(1000, 28);
	header.writeInt32LE(1, 32);
	return Buffer.concat([header, ...records]);
}

/** A ring of a polygon: its points in order, the last one repeating the first. */
export type ShpRing = { x: number; y: number }[];

/**
 * Parses the records of a polygon .shp file (shape type 5, the format ISTAT publishes its
 * boundaries in): each record's rings, outer rings clockwise and holes counterclockwise, or
 * null for a record without geometry. Records are in the order of the .dbf's.
 */
export function readShpPolygons(data: Buffer): (ShpRing[] | null)[] {
	if (data.length < 100 || data.readInt32BE(0) !== 9994) throw new Error("Not a shapefile");
	const fileLength = data.readInt32BE(24) * 2;
	if (fileLength > data.length) throw new Error("Shapefile truncated");
	const shapeType = data.readInt32LE(32);
	if (shapeType !== 5 && shapeType !== 0) throw new Error(`Shapefile of shape type ${shapeType}`);
	const polygons: (ShpRing[] | null)[] = [];
	let offset = 100;
	while (offset + 8 <= fileLength) {
		const contentLength = data.readInt32BE(offset + 4) * 2;
		const start = offset + 8;
		if (start + contentLength > fileLength) throw new Error("Shapefile record truncated");
		const type = data.readInt32LE(start);
		if (type === 0) {
			polygons.push(null);
		} else if (type === 5) {
			const parts = data.readInt32LE(start + 36);
			const count = data.readInt32LE(start + 40);
			const partsAt = start + 44;
			const pointsAt = partsAt + parts * 4;
			if (pointsAt + count * 16 > start + contentLength)
				throw new Error("Polygon record truncated");
			const rings: ShpRing[] = [];
			for (let part = 0; part < parts; part++) {
				const first = data.readInt32LE(partsAt + part * 4);
				const last = part + 1 < parts ? data.readInt32LE(partsAt + (part + 1) * 4) : count;
				const ring: ShpRing = [];
				for (let point = first; point < last; point++) {
					ring.push({
						x: data.readDoubleLE(pointsAt + point * 16),
						y: data.readDoubleLE(pointsAt + point * 16 + 8),
					});
				}
				if (ring.length >= 4) rings.push(ring);
			}
			polygons.push(rings.length > 0 ? rings : null);
		} else {
			throw new Error(`Shapefile record of shape type ${type}`);
		}
		offset = start + contentLength;
	}
	return polygons;
}

/** Writes a polygon .shp (shape type 5): fixtures only. */
export function writeShpPolygons(polygons: readonly (ShpRing[] | null)[]): Buffer {
	const records = polygons.map((rings, index) => {
		if (!rings) {
			const record = Buffer.alloc(12);
			record.writeInt32BE(index + 1, 0);
			record.writeInt32BE(2, 4);
			record.writeInt32LE(0, 8);
			return record;
		}
		const points = rings.flat();
		const content = 44 + rings.length * 4 + points.length * 16;
		const record = Buffer.alloc(8 + content);
		record.writeInt32BE(index + 1, 0);
		record.writeInt32BE(content / 2, 4);
		record.writeInt32LE(5, 8);
		const xs = points.map((point) => point.x);
		const ys = points.map((point) => point.y);
		record.writeDoubleLE(Math.min(...xs), 12);
		record.writeDoubleLE(Math.min(...ys), 20);
		record.writeDoubleLE(Math.max(...xs), 28);
		record.writeDoubleLE(Math.max(...ys), 36);
		record.writeInt32LE(rings.length, 44);
		record.writeInt32LE(points.length, 48);
		let first = 0;
		rings.forEach((ring, part) => {
			record.writeInt32LE(first, 52 + part * 4);
			first += ring.length;
		});
		const pointsAt = 52 + rings.length * 4;
		points.forEach((point, at) => {
			record.writeDoubleLE(point.x, pointsAt + at * 16);
			record.writeDoubleLE(point.y, pointsAt + at * 16 + 8);
		});
		return record;
	});
	const header = Buffer.alloc(100);
	const length = 100 + records.reduce((sum, record) => sum + record.length, 0);
	header.writeInt32BE(9994, 0);
	header.writeInt32BE(length / 2, 24);
	header.writeInt32LE(1000, 28);
	header.writeInt32LE(5, 32);
	return Buffer.concat([header, ...records]);
}
