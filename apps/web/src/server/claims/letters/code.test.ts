import { randomBytes } from "node:crypto";
import { LETTER_CODE_ALPHABET, LETTER_CODE_LENGTH } from "@apercura/core/claim-letter";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetPlatformKeyring } from "~/server/crypto/platform";
import {
	hashLetterCode,
	letterCodeMatches,
	newLetterCode,
	openLetterCode,
	resealLetterCode,
	sealLetterCode,
} from "./code";
import { claimLettersEnabled } from "./config";

const oldKey = `t1:${randomBytes(32).toString("base64")}`;
const newKey = `t2:${randomBytes(32).toString("base64")}`;
const indexKey = randomBytes(32).toString("base64");

describe("the code of a letter", () => {
	beforeAll(() => {
		vi.stubEnv("ENCRYPTION_KEYS", oldKey);
		vi.stubEnv("ENCRYPTION_ACTIVE_KEY", "t1");
		vi.stubEnv("BLIND_INDEX_KEY", indexKey);
		resetPlatformKeyring();
	});
	afterAll(() => {
		vi.unstubAllEnvs();
		resetPlatformKeyring();
	});

	it("is eight characters nobody mistakes for one another, drawn anew each time", () => {
		const codes = Array.from({ length: 200 }, newLetterCode);
		for (const code of codes) {
			expect(code).toHaveLength(LETTER_CODE_LENGTH);
			for (const char of code) expect(LETTER_CODE_ALPHABET).toContain(char);
		}
		expect(new Set(codes).size).toBe(codes.length);
	});

	it("is compared with a hash of its own letter, which nobody makes without the app's key", () => {
		const stored = hashLetterCode("ACDEFGHJ", "letter-a");
		expect(stored).not.toContain("ACDEFGHJ");
		expect(hashLetterCode("ACDEFGHJ", "letter-b")).not.toBe(stored);
		expect(letterCodeMatches("ACDEFGHJ", stored, "letter-a")).toBe(true);
		expect(letterCodeMatches("ACDEFGHK", stored, "letter-a")).toBe(false);
		expect(letterCodeMatches("ACDEFGHJ", stored, "letter-b")).toBe(false);
		expect(letterCodeMatches("ACDEFGHJ", "", "letter-a")).toBe(false);
		vi.stubEnv("BLIND_INDEX_KEY", randomBytes(32).toString("base64"));
		expect(letterCodeMatches("ACDEFGHJ", stored, "letter-a")).toBe(false);
		vi.stubEnv("BLIND_INDEX_KEY", "");
		expect(() => hashLetterCode("ACDEFGHJ", "letter-a")).toThrow();
		vi.stubEnv("BLIND_INDEX_KEY", indexKey);
	});

	it("can be read again for the print, from its own letter only", () => {
		const sealed = sealLetterCode("ACDEFGHJ", "letter-a");
		expect(sealed).not.toContain("ACDEFGHJ");
		expect(openLetterCode(sealed, "letter-a")).toBe("ACDEFGHJ");
		expect(() => openLetterCode(sealed, "letter-b")).toThrow();
	});

	it("follows a key rotation, once", () => {
		const sealed = sealLetterCode("ACDEFGHJ", "letter-a");
		const stored = hashLetterCode("ACDEFGHJ", "letter-a");
		expect(resealLetterCode(sealed, "letter-a")).toBeNull();
		vi.stubEnv("ENCRYPTION_KEYS", `${oldKey},${newKey}`);
		vi.stubEnv("ENCRYPTION_ACTIVE_KEY", "t2");
		resetPlatformKeyring();
		const resealed = resealLetterCode(sealed, "letter-a");
		expect(resealed).not.toBeNull();
		expect(openLetterCode(resealed ?? "", "letter-a")).toBe("ACDEFGHJ");
		expect(resealLetterCode(resealed ?? "", "letter-a")).toBeNull();
		// A letter on its way keeps its code.
		expect(letterCodeMatches("ACDEFGHJ", stored, "letter-a")).toBe(true);
	});
});

describe("claimLettersEnabled", () => {
	it("asks for the flag and the keys", () => {
		const keys = {
			ENCRYPTION_KEYS: oldKey,
			ENCRYPTION_ACTIVE_KEY: "t1",
			BLIND_INDEX_KEY: indexKey,
		};
		expect(claimLettersEnabled({ ...keys, FEATURE_CLAIM_BY_POST: "true" })).toBe(true);
		expect(claimLettersEnabled({ ...keys, FEATURE_CLAIM_BY_POST: "1" })).toBe(true);
		expect(claimLettersEnabled(keys)).toBe(false);
		expect(claimLettersEnabled({ ...keys, FEATURE_CLAIM_BY_POST: "false" })).toBe(false);
		for (const missing of Object.keys(keys)) {
			const env = { ...keys, FEATURE_CLAIM_BY_POST: "true", [missing]: undefined };
			expect(claimLettersEnabled(env), missing).toBe(false);
		}
	});
});
