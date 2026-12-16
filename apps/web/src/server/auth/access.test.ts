import { describe, expect, it } from "vitest";
import { membershipCan, type Permissions, roleCan, TEMPORARY_ROLE } from "./access";

const cases: Array<[Permissions, { owner: boolean; practitioner: boolean; assistant: boolean }]> = [
	[{ agenda: ["read"] }, { owner: true, practitioner: true, assistant: true }],
	[{ agenda: ["write"] }, { owner: true, practitioner: true, assistant: true }],
	[{ agenda: ["open"] }, { owner: true, practitioner: false, assistant: false }],
	[{ page: ["read"] }, { owner: true, practitioner: true, assistant: false }],
	[{ page: ["update"] }, { owner: true, practitioner: true, assistant: false }],
	[{ security: ["read"] }, { owner: true, practitioner: false, assistant: false }],
	[{ security: ["update"] }, { owner: true, practitioner: false, assistant: false }],
	[{ member: ["create"] }, { owner: true, practitioner: false, assistant: false }],
	[{ invitation: ["create"] }, { owner: true, practitioner: false, assistant: false }],
	[{ calls: ["read"] }, { owner: true, practitioner: true, assistant: true }],
	[{ calls: ["write"] }, { owner: true, practitioner: true, assistant: true }],
	[{ calls: ["manage"] }, { owner: true, practitioner: false, assistant: false }],
	[{ locum: ["read"] }, { owner: true, practitioner: true, assistant: true }],
	[{ locum: ["write"] }, { owner: true, practitioner: true, assistant: true }],
	[{ locum: ["engage"] }, { owner: true, practitioner: true, assistant: false }],
	[{ audit: ["read"] }, { owner: true, practitioner: false, assistant: false }],
	[{ billing: ["manage"] }, { owner: true, practitioner: false, assistant: false }],
	[{ organization: ["delete"] }, { owner: true, practitioner: false, assistant: false }],
	[
		{ agenda: ["write"], page: ["update"] },
		{ owner: true, practitioner: true, assistant: false },
	],
];

describe("organization roles", () => {
	for (const [permissions, expected] of cases) {
		it(`${JSON.stringify(permissions)}`, () => {
			expect({
				owner: roleCan("owner", permissions),
				practitioner: roleCan("practitioner", permissions),
				assistant: roleCan("assistant", permissions),
			}).toEqual(expected);
		});
	}

	it("grants nothing to unknown roles, including Better Auth's built-in ones", () => {
		for (const role of ["admin", "member", "", "Owner", "__proto__", "constructor"]) {
			expect(roleCan(role, { agenda: ["read"] })).toBe(false);
		}
	});

	it("reads comma-separated roles as the union of their permissions", () => {
		expect(roleCan("assistant,practitioner", { page: ["update"] })).toBe(true);
		expect(roleCan("assistant, admin", { page: ["update"] })).toBe(false);
	});

	it("holds a temporary membership to the agenda, whatever its role grants", () => {
		const scope = { practitionerId: 1, from: new Date(0), until: new Date(1) };
		for (const role of [TEMPORARY_ROLE, "owner"]) {
			const temporary = { role, scope };
			expect(membershipCan(temporary, { agenda: ["read"] })).toBe(true);
			expect(membershipCan(temporary, { agenda: ["write"] })).toBe(true);
			for (const permissions of [
				{ locum: ["read"] },
				{ calls: ["read"] },
				{ page: ["read"] },
				{ member: ["update"] },
				{ invitation: ["create"] },
				{ audit: ["read"] },
				{ billing: ["manage"] },
				{ security: ["read"] },
				{ agenda: ["read"], locum: ["read"] },
				{},
			] as Permissions[]) {
				expect(membershipCan(temporary, permissions), JSON.stringify(permissions)).toBe(false);
			}
		}
		expect(membershipCan({ role: TEMPORARY_ROLE, scope }, { agenda: ["open"] })).toBe(false);
		expect(membershipCan({ role: "assistant", scope: null }, { locum: ["read"] })).toBe(true);
	});

	it("never authorizes an empty request", () => {
		expect(roleCan("owner", {})).toBe(false);
		expect(roleCan("owner", { agenda: [] })).toBe(false);
	});
});
