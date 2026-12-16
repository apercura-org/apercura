import { describe, expect, it } from "vitest";
import { messageParts } from "./message-links";

const origin = "https://apercura.example";
const links = (message: string) =>
	messageParts(message, origin).flatMap(({ href }) => (href ? [href] : []));

describe("links of a message", () => {
	it("links the pages of this instance and keeps every word", () => {
		const page = `${origin}/fr/praticien/camille-exemple`;
		const message = `Ma page : ${page}.\nEt celle-ci (${origin}/fr?q=a) ?`;
		const parts = messageParts(message, origin);
		expect(parts.map(({ text }) => text).join("")).toBe(message);
		expect(links(message)).toEqual([page, `${origin}/fr?q=a`]);
	});

	it("leaves every other address as text", () => {
		for (const address of [
			"https://example.org/formulaire",
			"http://apercura.example/fr",
			"https://apercura.example.org/fr",
			"https://apercura.example@example.org/fr",
			"https://camille:secret@apercura.example/fr",
			"https://apercura.example:8443/fr",
			"https://apercura.example/api/auth/verify-email?token=abc",
			"javascript:alert(1)",
			"www.apercura.example/fr",
			"https://",
		]) {
			expect(messageParts(`Voir ${address} demain`, origin), address).toEqual([
				{ text: `Voir ${address} demain` },
			]);
		}
	});
});
