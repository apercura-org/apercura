import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import sharp from "sharp";
import { MAX_PHOTO_BYTES, PhotoError } from "~/server/profile/photo";
import { photoUrl, type StorageDriver } from "~/server/storage";
import { changeDraft, dropLogo, lockDraft } from "./service";

const LOGO_FORMATS: ReadonlySet<string | undefined> = new Set(["jpeg", "png", "webp"]);
/** The largest side of a stored logo: printed at 96 px of height at most, on dense screens too. */
const LOGO_SIZE = { width: 640, height: 320 };

/**
 * Re-encodes a logo: JPEG, PNG or WebP of 5 MB at most, decoded by sharp (the declared type is
 * never trusted), without metadata. Kept whole, unlike a portrait, on white: a dark logo stays
 * readable in the dark theme.
 */
async function processLogo(input: Uint8Array) {
	if (input.byteLength > MAX_PHOTO_BYTES) throw new PhotoError("TOO_LARGE");
	try {
		const image = sharp(input, { failOn: "error", limitInputPixels: 40_000_000 });
		const { format } = await image.metadata();
		if (!LOGO_FORMATS.has(format)) throw new PhotoError("UNSUPPORTED");
		return await image
			.rotate()
			.resize({ ...LOGO_SIZE, fit: "inside", withoutEnlargement: true })
			.flatten({ background: "#ffffff" })
			.webp({ quality: 88 })
			.toBuffer();
	} catch (error) {
		// What sharp cannot read is not one of the three formats, whatever it says.
		throw error instanceof PhotoError ? error : new PhotoError("UNSUPPORTED");
	}
}

/** Stores a logo in the draft. It is online, like the text, once an administrator read it. */
export async function setDraftLogo(
	db: Database,
	storage: StorageDriver,
	territoryId: string,
	bytes: Uint8Array,
) {
	const body = await processLogo(bytes);
	const key = `photos/${randomUUID()}.webp`;
	await storage.put(key, body, "image/webp");
	return db.transaction(async (tx) => {
		const draft = await lockDraft(tx, territoryId, null);
		const { revision } = await changeDraft(tx, draft, { logoKey: key });
		await dropLogo(tx, draft.logoKey);
		return { revision, url: photoUrl(key) };
	});
}
