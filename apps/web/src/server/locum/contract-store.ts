import "server-only";
import { randomUUID } from "node:crypto";
import { openBytes, resealBytes, sealBytes } from "~/server/crypto/platform";
import { getStorage, type StorageDriver } from "~/server/storage";

/*
 * The contracts' PDFs: ciphertexts of the platform key in the private object storage, as the claim
 * documents are. Nothing here deletes one for good: a trigger queues what a row stops naming
 * (migration 0070), and the claim-documents job empties the queue.
 */

const TABLE = "contracts";
const COLUMN = "document";

/**
 * Runs a transaction that stores documents. An object cannot be rolled back with it, so what was
 * written before a failure is deleted; if that fails too, an unreadable object is left behind.
 */
export async function storing<T>(
	run: (store: (contractId: string, bytes: Uint8Array) => Promise<string>) => Promise<T>,
): Promise<T> {
	const storage = getStorage();
	const written: string[] = [];
	try {
		return await run(async (contractId, bytes) => {
			const key = `contracts/${randomUUID()}`;
			written.push(key);
			const sealed = sealBytes(bytes, TABLE, COLUMN, contractId);
			await storage.put(key, sealed, "application/octet-stream");
			return key;
		});
	} catch (error) {
		await Promise.allSettled(written.map((key) => storage.delete(key)));
		throw error;
	}
}

/** A stored document in clear, or null when the object is gone. */
export async function readDocument(contractId: string, key: string): Promise<Uint8Array | null> {
	const object = await getStorage().get(key);
	return object && openBytes(object.body, TABLE, COLUMN, contractId);
}

/** Key rotation: whether the document had to be encrypted again with the active key. */
export async function resealDocument(storage: StorageDriver, key: string, contractId: string) {
	const object = await storage.get(key);
	const sealed = object && resealBytes(object.body, TABLE, COLUMN, contractId);
	if (!sealed) return false;
	await storage.put(key, sealed, "application/octet-stream");
	return true;
}
