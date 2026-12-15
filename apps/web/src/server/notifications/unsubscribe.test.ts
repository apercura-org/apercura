import { describe, expect, it } from "vitest";
import { readUnsubscribeToken, unsubscribeToken } from "./unsubscribe";

const SECRET = "s".repeat(44);
const target = { userId: "user.with:odd/characters", topic: "bookings" } as const;

describe("unsubscribe tokens", () => {
	it("give back the account and the topic they were signed for", () => {
		expect(readUnsubscribeToken(unsubscribeToken(target, SECRET), SECRET)).toEqual(target);
	});

	it("are bound to both, and to the server's secret", () => {
		const token = unsubscribeToken(target, SECRET);
		const [topic, user, signature] = token.split(".");
		const other = unsubscribeToken({ ...target, userId: "someone-else" }, SECRET).split(".")[1];
		for (const forged of [
			`account.${user}.${signature}`,
			`${topic}.${other}.${signature}`,
			`${topic}.${user}.${signature?.slice(1)}A`,
			`${topic}.${user}`,
			`${token}.x`,
			"",
		]) {
			expect(readUnsubscribeToken(forged, SECRET), forged).toBeNull();
		}
		expect(readUnsubscribeToken(token, "t".repeat(44))).toBeNull();
	});
});
