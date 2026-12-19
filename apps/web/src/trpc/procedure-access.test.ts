/**
 * Every procedure of the app router, with the access it must require. A new
 * procedure fails this test until its path is listed here, so its access is a
 * decision someone reviewed. Then each procedure is called the way an attacker
 * would: signed out, signed in without a second factor, as a non-member, as a
 * non-administrator; the middleware must refuse before any handler runs.
 */
import type { Database } from "@apercura/db";
import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import { membershipCan, type Permissions, TEMPORARY_ROLE } from "~/server/auth/access";
import { type Context, createCallerFactory, type ProcedureMeta, type SessionContext } from "./init";
import { appRouter } from "./routers/_app";

const PUBLIC = { access: "public" } as const;
const AUTHED = { access: "authed" } as const;
const MFA = { access: "mfa" } as const;
const ADMIN = { access: "platformAdmin" } as const;
const member = (permissions: Permissions) => ({ access: "member", permissions }) as const;
/** A structure's team only, or a practice's as well: every other procedure refuses a structure. */
const structure = (permissions: Permissions) =>
	({ access: "member", permissions, of: "structure" }) as const;
const anyTeam = (permissions: Permissions) =>
	({ access: "member", permissions, of: "any" }) as const;

const AGENDA_READ = anyTeam({ agenda: ["read"] });
const AGENDA_WRITE = anyTeam({ agenda: ["write"] });
const AGENDA_OWNER = anyTeam({ agenda: ["open"] });
/** Of a practice alone: a structure is given its agendas, and links nobody's own calendar. */
const PRACTICE_AGENDA_OWNER = member({ agenda: ["open"] });
const PAGE_READ = member({ page: ["read"] });
const PAGE_WRITE = member({ page: ["update"] });
const LOCUM_READ = member({ locum: ["read"] });
const LOCUM_WRITE = member({ locum: ["write"] });
const LOCUM_ENGAGE = member({ locum: ["engage"] });
const BILLING = member({ billing: ["manage"] });
const CALLS_READ = member({ calls: ["read"] });
const CALLS_WRITE = member({ calls: ["write"] });
const CALLS_OWNER = member({ calls: ["manage"] });
const ORGANIZATION = member({ organization: ["update"] });

const EXPECTED: Record<string, ProcedureMeta> = {
	"health.ping": PUBLIC,

	"account.status": AUTHED,
	"account.sessions": MFA,
	"account.revokeSession": MFA,
	"account.memberships": MFA,
	"account.deletionPlan": MFA,
	"account.delete": MFA,

	// Each person's own: no organization is named, the account is the session's.
	"notifications.unread": MFA,
	"notifications.list": MFA,
	"notifications.markRead": MFA,
	"notifications.settings": MFA,
	"notifications.setPreference": MFA,
	"notifications.registerDevice": MFA,
	"notifications.removeDevice": MFA,

	"search.who": PUBLIC,
	"search.where": PUBLIC,
	"search.townEmbed": PUBLIC,

	// Patients book without an account: rate limits, proof of work, email codes, opaque tokens.
	"booking.challenge": PUBLIC,
	"booking.options": PUBLIC,
	"booking.slots": PUBLIC,
	"booking.hold": PUBLIC,
	"booking.resendCode": PUBLIC,
	"booking.verify": PUBLIC,
	"booking.release": PUBLIC,
	"booking.manage.get": PUBLIC,
	"booking.manage.confirm": PUBLIC,
	"booking.manage.cancel": PUBLIC,
	"booking.manage.slots": PUBLIC,
	"booking.manage.reschedule": PUBLIC,
	"booking.manage.sendMessage": PUBLIC,
	"booking.manage.declineSms": PUBLIC,
	"booking.waitlist.join": PUBLIC,
	"booking.waitlist.resendCode": PUBLIC,
	"booking.waitlist.verify": PUBLIC,

	"newPatientAlerts.ask": PUBLIC,

	"agenda.list": AGENDA_READ,
	"agenda.calendars": AGENDA_READ,
	"agenda.create": AGENDA_WRITE,
	"agenda.block": AGENDA_WRITE,
	"agenda.cancel": AGENDA_WRITE,
	"agenda.decide": AGENDA_WRITE,
	"agenda.noShow": AGENDA_WRITE,
	"agenda.messages.list": AGENDA_READ,
	"agenda.messages.unread": AGENDA_READ,
	"agenda.messages.get": AGENDA_READ,
	"agenda.messages.send": AGENDA_WRITE,
	"agenda.messages.setClosed": AGENDA_WRITE,
	"agenda.messages.read": AGENDA_READ,

	"calendar.list": AGENDA_OWNER,
	"calendar.overview": AGENDA_OWNER,
	"calendar.rotateFeed": AGENDA_OWNER,
	"calendar.revokeFeed": AGENDA_OWNER,
	"calendar.requirements": PRACTICE_AGENDA_OWNER,
	"calendar.presets": PRACTICE_AGENDA_OWNER,
	"calendar.create": PRACTICE_AGENDA_OWNER,
	"calendar.update": AGENDA_OWNER,
	"calendar.setStatus": AGENDA_OWNER,
	"calendar.saveType": AGENDA_OWNER,
	"calendar.replaceRules": AGENDA_OWNER,
	"calendar.addException": AGENDA_OWNER,
	"calendar.removeException": AGENDA_OWNER,
	"calendar.searchCommunes": AGENDA_OWNER,
	"calendar.communesAround": AGENDA_OWNER,
	"calendarSync.status": PRACTICE_AGENDA_OWNER,
	"calendarSync.linkIcs": PRACTICE_AGENDA_OWNER,
	"calendarSync.linkCaldav": PRACTICE_AGENDA_OWNER,
	"calendarSync.startAccount": PRACTICE_AGENDA_OWNER,
	"calendarSync.remoteCalendars": PRACTICE_AGENDA_OWNER,
	"calendarSync.choose": PRACTICE_AGENDA_OWNER,
	"calendarSync.refresh": PRACTICE_AGENDA_OWNER,
	"calendarSync.unlink": PRACTICE_AGENDA_OWNER,
	"sms.settings": AGENDA_OWNER,
	"sms.update": AGENDA_OWNER,

	"homeRounds.day": AGENDA_READ,
	"homeRounds.proposal": AGENDA_READ,
	"homeRounds.setMovable": AGENDA_WRITE,
	"homeRounds.move": AGENDA_WRITE,
	"homeRounds.settings": AGENDA_OWNER,
	"homeRounds.saveSettings": AGENDA_OWNER,

	"teleconsultation.types": AGENDA_OWNER,
	"teleconsultation.setType": AGENDA_OWNER,
	"teleconsultation.state": AGENDA_READ,
	"teleconsultation.open": AGENDA_WRITE,
	"teleconsultation.admit": AGENDA_WRITE,
	"teleconsultation.end": AGENDA_WRITE,
	"teleconsultation.patient.status": PUBLIC,
	"teleconsultation.patient.join": PUBLIC,

	"team.list": anyTeam({ member: ["update"] }),
	"team.invite": anyTeam({ invitation: ["create"] }),
	"team.cancelInvitation": anyTeam({ invitation: ["cancel"] }),
	"team.updateRole": anyTeam({ member: ["update"] }),
	"team.remove": anyTeam({ member: ["delete"] }),
	"team.mine": MFA,
	"team.invitation": MFA,
	"team.accept": MFA,
	"team.decline": MFA,

	"audit.list": anyTeam({ audit: ["read"] }),

	"claims.mine": MFA,
	"claims.preview": MFA,
	"claims.start": MFA,
	"claims.get": MFA,
	"claims.sendRegistryEmail": MFA,
	"claims.pscResult": MFA,
	"claims.phoneCode": MFA,
	"claims.submit": MFA,
	// The registry email link: the token alone proves control of the practice's mailbox.
	"claims.confirmEmail": PUBLIC,
	"claims.withdraw": MFA,

	// A code sent by post (FEATURE_CLAIM_BY_POST): the claimant's side, then the administrators'.
	"claimLetters.get": MFA,
	"claimLetters.request": MFA,
	"claimLetters.giveUp": MFA,
	"claimLetters.redeem": MFA,
	"claimLetters.queue": ADMIN,
	"claimLetters.markSent": ADMIN,
	"claimLetters.stop": ADMIN,

	"profile.get": PAGE_READ,
	"profile.save": PAGE_WRITE,
	"profile.publish": PAGE_WRITE,
	"profile.setSiteHidden": PAGE_WRITE,
	"profile.addSite": PAGE_WRITE,
	"profile.removeSite": PAGE_WRITE,
	"profile.removePhoto": PAGE_WRITE,
	"profile.setRemoved": member({ organization: ["delete"] }),

	// The owner publishes it under their own name: nobody else of the team.
	"practiceSite.get": ORGANIZATION,
	"practiceSite.save": ORGANIZATION,
	"practiceSite.publish": ORGANIZATION,
	"practiceSite.unpublish": ORGANIZATION,

	// Opening hours, new patients and absences, with the rights of the page editor.
	"schedule.get": anyTeam({ page: ["read"] }),
	"schedule.saveHours": anyTeam({ page: ["update"] }),
	"schedule.saveNewPatients": PAGE_WRITE,
	"schedule.saveAbsence": anyTeam({ page: ["update"] }),
	"schedule.deleteAbsence": anyTeam({ page: ["update"] }),
	"schedule.saveException": anyTeam({ page: ["update"] }),
	"schedule.deleteException": anyTeam({ page: ["update"] }),

	// A practice's page alone, as the statement about new patients (FEATURE_ANNOUNCEMENTS).
	"announcements.get": PAGE_READ,
	"announcements.save": PAGE_WRITE,
	"announcements.delete": PAGE_WRITE,

	// Pages managed by their structure: its claim, then what its team may do, then the answers of
	// the practitioners it invites, for the page they own.
	"structures.preview": MFA,
	"structures.startClaim": MFA,
	"structures.get": structure({ page: ["read"] }),
	"structures.save": structure({ page: ["update"] }),
	"structures.professionals": structure({ organization: ["update"] }),
	"structures.invite": structure({ organization: ["update"] }),
	"structures.removeProfessional": structure({ organization: ["update"] }),
	"structures.transfer": structure({ organization: ["delete"] }),
	"structures.close": structure({ organization: ["delete"] }),
	"structures.ofPractice": ORGANIZATION,
	"structures.answer": ORGANIZATION,
	"structureAgendas.ofStructure": structure({ organization: ["update"] }),
	"structureAgendas.invite": structure({ organization: ["update"] }),
	"structureAgendas.answerRequest": structure({ organization: ["update"] }),
	"structureAgendas.end": structure({ organization: ["update"] }),
	"structureAgendas.ofPractice": ORGANIZATION,
	"structureAgendas.ask": ORGANIZATION,
	"structureAgendas.answer": ORGANIZATION,
	"structureAgendas.leave": ORGANIZATION,

	"gdpr.requestRemoval": PUBLIC,
	"gdpr.report": PUBLIC,
	// "I am this practitioner": rate limited, proof of work, stored encrypted, no access granted.
	"practitionerContact.challenge": PUBLIC,
	"practitionerContact.submit": PUBLIC,

	// The API for professionals' software: its two public forms (rate limited, proof of work, no
	// access granted), then the administrators' screens. `/api/v1` itself checks its own keys.
	"proApi.challenge": PUBLIC,
	"proApi.request": PUBLIC,
	"proApi.optOut": PUBLIC,
	"proApi.admin.requests": ADMIN,
	"proApi.admin.readRequest": ADMIN,
	"proApi.admin.setRequestStatus": ADMIN,
	"proApi.admin.keys": ADMIN,
	"proApi.admin.createKey": ADMIN,
	"proApi.admin.revokeKey": ADMIN,
	"proApi.admin.optouts": ADMIN,
	"proApi.admin.addOptout": ADMIN,
	"proApi.admin.checkList": ADMIN,

	// Aggregated counts and the checklist, for those who may read the page (not assistants).
	"stats.page": PAGE_READ,

	// Paid services: the owner of the practice alone.
	"billing.overview": BILLING,
	"billing.refresh": BILLING,
	"billing.setCap": BILLING,
	"billing.checkout": BILLING,
	"billing.portal": BILLING,

	// Replacements: the person as a locum (their own profile), then the practice's side.
	"locum.profile.get": MFA,
	"locum.profile.save": MFA,
	"locum.profile.towns": MFA,
	"locum.licence.mine": MFA,
	"locum.licence.withdraw": MFA,
	"locum.availability.between": MFA,
	"locum.availability.set": MFA,
	"locum.availability.fill": MFA,
	"locum.search.forYou": MFA,
	"locum.search.list": MFA,
	"locum.search.get": MFA,
	"locum.applications.mine": MFA,
	"locum.applications.send": MFA,
	"locum.applications.withdraw": MFA,
	"locum.applications.confirmTerms": MFA,
	"locum.engagements.mine": MFA,
	"locum.engagements.get": MFA,
	"locum.engagements.cancel": MFA,
	"locum.proposals.mine": MFA,
	"locum.proposals.accept": MFA,
	"locum.proposals.decline": MFA,
	"locum.favourites.practices": MFA,
	"locum.favourites.setPractice": MFA,
	// Either side of a conversation: the service reads which one from the conversation itself.
	"locum.messages.mine": MFA,
	"locum.messages.open": MFA,
	"locum.messages.get": MFA,
	"locum.messages.send": MFA,
	"locum.messages.remove": MFA,
	"locum.messages.read": MFA,
	"locum.messages.close": MFA,
	"locum.messages.report": MFA,
	"locum.messages.ofPractice": LOCUM_WRITE,
	"locum.missions.form": LOCUM_WRITE,
	"locum.missions.list": LOCUM_READ,
	"locum.missions.get": LOCUM_READ,
	"locum.missions.create": LOCUM_WRITE,
	"locum.missions.update": LOCUM_WRITE,
	"locum.missions.open": LOCUM_WRITE,
	"locum.missions.cancel": LOCUM_WRITE,
	"locum.missions.applications": LOCUM_READ,
	"locum.applications.decline": LOCUM_WRITE,
	// Committing the practice, or ending what it committed to: never an assistant.
	"locum.applications.accept": LOCUM_ENGAGE,
	"locum.proposals.locums": LOCUM_READ,
	"locum.proposals.sent": LOCUM_READ,
	"locum.proposals.send": LOCUM_ENGAGE,
	"locum.favourites.locums": LOCUM_READ,
	"locum.favourites.setLocum": LOCUM_WRITE,
	"locum.engagements.getForPractice": LOCUM_READ,
	"locum.engagements.cancelForPractice": LOCUM_ENGAGE,
	// Who takes part and who reads a conversation is decided by the service, from the account.
	"messaging.inbox": MFA,
	"messaging.towns": MFA,
	"messaging.search": MFA,
	"messaging.colleague": MFA,
	"messaging.start": MFA,
	"messaging.get": MFA,
	"messaging.send": MFA,
	"messaging.remove": MFA,
	"messaging.read": MFA,
	"messaging.accept": MFA,
	"messaging.decline": MFA,
	"messaging.block": MFA,
	"messaging.unblock": MFA,
	"messaging.report": MFA,
	"messaging.settings": MFA,
	"messaging.saveSettings": MFA,
	"messaging.openingContacts": MFA,
	"messaging.openFromAnswer": MFA,

	// Openings: another practitioner reads and answers, then the practice's side.
	"openings.towns": MFA,
	"openings.list": MFA,
	"openings.get": MFA,
	"openings.answers.mine": MFA,
	"openings.answers.send": MFA,
	"openings.answers.withdraw": MFA,
	"openings.ofPractice.form": LOCUM_WRITE,
	"openings.ofPractice.list": LOCUM_READ,
	"openings.ofPractice.get": LOCUM_READ,
	"openings.ofPractice.create": LOCUM_WRITE,
	"openings.ofPractice.update": LOCUM_WRITE,
	"openings.ofPractice.show": LOCUM_WRITE,
	"openings.ofPractice.end": LOCUM_WRITE,
	"openings.ofPractice.answers": LOCUM_READ,
	"openings.ofPractice.decline": LOCUM_WRITE,
	// It gives the practice's e-mail address away: never an assistant.
	"openings.ofPractice.accept": LOCUM_ENGAGE,
	// Territories: their editors (the membership is checked by the router), then an administrator.
	"territories.mine": MFA,
	"territories.get": MFA,
	"territories.figures": MFA,
	"territories.save": MFA,
	"territories.removeLogo": MFA,
	"territories.submit": MFA,
	"territories.adminList": ADMIN,
	"territories.adminGet": ADMIN,
	"territories.create": ADMIN,
	"territories.update": ADMIN,
	"territories.setOnline": ADMIN,
	"territories.addEditor": ADMIN,
	"territories.removeEditor": ADMIN,
	"territories.approve": ADMIN,
	"territories.refuse": ADMIN,

	// The phone assistant: the team reads its calls and handles its messages, the owner sets it.
	"voice.settings": CALLS_OWNER,
	"voice.save": CALLS_OWNER,
	"voice.calls": CALLS_READ,
	"voice.transcript": CALLS_READ,
	"voice.messages": CALLS_READ,
	"voice.setMessageHandled": CALLS_WRITE,
	"voice.simulation.start": CALLS_OWNER,
	"voice.simulation.say": CALLS_OWNER,
	"voice.simulation.end": CALLS_OWNER,
	// Statements of fees: the same procedures for the locum, then for a member of the practice.
	"locum.statements.mine.ofEngagement": MFA,
	"locum.statements.mine.get": MFA,
	"locum.statements.mine.read": MFA,
	"locum.statements.mine.year": MFA,
	"locum.statements.mine.setCollector": MFA,
	"locum.statements.mine.create": MFA,
	"locum.statements.mine.correct": MFA,
	"locum.statements.mine.save": MFA,
	"locum.statements.mine.discard": MFA,
	"locum.statements.mine.send": MFA,
	"locum.statements.mine.revise": MFA,
	"locum.statements.mine.accept": MFA,
	"locum.statements.mine.contest": MFA,
	"locum.statements.mine.billing": MFA,
	"locum.statements.mine.saveBilling": MFA,
	"locum.statements.mine.feeNoteForm": MFA,
	"locum.statements.mine.issueFeeNote": MFA,
	"locum.statements.mine.issueCreditNote": MFA,
	"locum.statements.mine.proposeWorkedDays": MFA,
	"locum.statements.mine.confirmWorkedDays": MFA,
	// An assistant prepares a statement; only an owner or a practitioner commits the practice.
	"locum.statements.practice.ofEngagement": LOCUM_READ,
	"locum.statements.practice.get": LOCUM_READ,
	"locum.statements.practice.read": LOCUM_READ,
	"locum.statements.practice.year": LOCUM_READ,
	"locum.statements.practice.setCollector": LOCUM_ENGAGE,
	"locum.statements.practice.create": LOCUM_WRITE,
	"locum.statements.practice.correct": LOCUM_WRITE,
	"locum.statements.practice.save": LOCUM_WRITE,
	"locum.statements.practice.discard": LOCUM_WRITE,
	"locum.statements.practice.send": LOCUM_ENGAGE,
	"locum.statements.practice.revise": LOCUM_ENGAGE,
	"locum.statements.practice.accept": LOCUM_ENGAGE,
	"locum.statements.practice.contest": LOCUM_ENGAGE,
	"locum.statements.practice.billing": LOCUM_ENGAGE,
	"locum.statements.practice.saveBilling": LOCUM_ENGAGE,
	"locum.statements.practice.feeNoteForm": LOCUM_ENGAGE,
	"locum.statements.practice.issueFeeNote": LOCUM_ENGAGE,
	"locum.statements.practice.issueCreditNote": LOCUM_ENGAGE,
	"locum.statements.practice.proposeWorkedDays": LOCUM_ENGAGE,
	"locum.statements.practice.confirmWorkedDays": LOCUM_ENGAGE,
	// Contracts: the locum's side, then a member of the practice's.
	"locum.contracts.mine.ofEngagement": MFA,
	"locum.contracts.mine.read": MFA,
	"locum.contracts.mine.complete": MFA,
	"locum.contracts.mine.requestChange": MFA,
	"locum.contracts.mine.sign": MFA,
	"locum.contracts.mine.signedOnPaper": MFA,
	"locum.contracts.mine.sentToCouncil": MFA,
	"locum.contracts.mine.keep": MFA,
	// An assistant prepares a draft; only an owner or a practitioner commits the practice.
	"locum.contracts.practice.ofEngagement": LOCUM_READ,
	"locum.contracts.practice.read": LOCUM_READ,
	"locum.contracts.practice.save": LOCUM_WRITE,
	"locum.contracts.practice.propose": LOCUM_ENGAGE,
	"locum.contracts.practice.reopen": LOCUM_ENGAGE,
	"locum.contracts.practice.abandon": LOCUM_ENGAGE,
	"locum.contracts.practice.sign": LOCUM_ENGAGE,
	"locum.contracts.practice.signedOnPaper": LOCUM_ENGAGE,
	"locum.contracts.practice.sentToCouncil": LOCUM_ENGAGE,
	"locum.contracts.practice.keep": LOCUM_ENGAGE,

	"locumHandover.get": MFA,
	"locumHandover.setNameConsent": MFA,
	"locumHandover.getForPractice": LOCUM_READ,
	"locumHandover.appointments": member({ locum: ["read"], agenda: ["read"] }),
	"locumHandover.publish": member({ locum: ["engage"], page: ["update"] }),
	"locumHandover.unpublish": member({ locum: ["engage"], page: ["update"] }),
	"locumHandover.grantAccess": LOCUM_ENGAGE,
	"locumHandover.revokeAccess": LOCUM_ENGAGE,
	"locumHandover.saveSheet": LOCUM_WRITE,

	"admin.claims.queue": ADMIN,
	"admin.claims.detail": ADMIN,
	"admin.claims.verifyPhone": ADMIN,
	"admin.claims.approve": ADMIN,
	"admin.claims.reject": ADMIN,
	"admin.licences.queue": ADMIN,
	"admin.licences.detail": ADMIN,
	"admin.licences.approve": ADMIN,
	"admin.licences.refuse": ADMIN,
	"admin.licences.revoke": ADMIN,
	"admin.reports.queue": ADMIN,
	"admin.reports.read": ADMIN,
	"admin.reports.resolve": ADMIN,
	"admin.contacts.queue": ADMIN,
	"admin.contacts.read": ADMIN,
	"admin.contacts.setStatus": ADMIN,
	"admin.removals.queue": ADMIN,
	"admin.removals.read": ADMIN,
	"admin.removals.decide": ADMIN,
	// Counts of the platform's use, nobody's own.
	"admin.figures": ADMIN,
};

type AnyProcedure = { _def: { meta?: ProcedureMeta; type: string } };
const procedures = appRouter._def.procedures as unknown as Record<string, AnyProcedure>;

/**
 * A database where nothing exists: every query resolves to no rows. Enough
 * for the membership and administrator lookups of the middleware.
 */
function emptyDatabase(): Database {
	const chain: unknown = new Proxy(() => undefined, {
		get: (_target, key) => {
			if (key === "then") {
				return (resolve: (rows: unknown[]) => void) => resolve([]);
			}
			return chain;
		},
		apply: () => chain,
	});
	return chain as Database;
}

function session(mfaVerifiedAt: Date | null): SessionContext {
	return {
		session: {
			id: "session-probe",
			userId: "user-probe",
			expiresAt: new Date(Date.now() + 3_600_000),
			mfaVerifiedAt,
			// A client-chosen active organization is never trusted.
			activeOrganizationId: "org-probe",
		},
		user: {
			id: "user-probe",
			email: "probe@example.test",
			name: "Probe",
			emailVerified: true,
		},
	};
}

function callerFor(current: SessionContext | null) {
	const ctx: Context = {
		headers: new Headers(),
		db: emptyDatabase,
		getSession: async () => current,
		rateLimit: async () => true,
	};
	return createCallerFactory(appRouter)(ctx);
}

type Callable = (input?: unknown) => Promise<unknown>;

function procedureOf(caller: unknown, path: string): Callable {
	return path
		.split(".")
		.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], caller) as Callable;
}

async function outcome(call: Promise<unknown>): Promise<string> {
	try {
		await call;
		return "OK";
	} catch (error) {
		if (error instanceof TRPCError) {
			return error.message === "MFA_REQUIRED" ? "MFA_REQUIRED" : error.code;
		}
		return "OTHER";
	}
}

describe("procedure access", () => {
	it("lists every procedure with the access its path requires", () => {
		const actual = Object.fromEntries(
			Object.entries(procedures).map(([path, procedure]) => [path, procedure._def.meta]),
		);
		expect(actual).toEqual(EXPECTED);
	});

	it("opens the agenda's own procedures, and no other, to a locum's temporary access", () => {
		// They hold the request to the access's practitioner and dates (`StaffContext.scope`): a
		// procedure that joins this list must too.
		const membership = {
			role: TEMPORARY_ROLE,
			scope: { practitionerId: 1, from: new Date(0), until: new Date(1) },
		};
		const reached = Object.entries(EXPECTED).flatMap(([path, meta]) =>
			meta.access === "member" && membershipCan(membership, meta.permissions ?? {}) ? [path] : [],
		);
		expect(reached).toEqual([
			"agenda.list",
			"agenda.calendars",
			"agenda.create",
			"agenda.block",
			"agenda.cancel",
			"agenda.decide",
			"agenda.noShow",
			"agenda.messages.list",
			"agenda.messages.unread",
			"agenda.messages.get",
			"agenda.messages.send",
			"agenda.messages.setClosed",
			"agenda.messages.read",
			"homeRounds.day",
			"homeRounds.proposal",
			"homeRounds.setMovable",
			"homeRounds.move",
			"teleconsultation.state",
			"teleconsultation.open",
			"teleconsultation.admit",
			"teleconsultation.end",
		]);
	});

	const restricted = Object.entries(EXPECTED).filter(([, meta]) => meta.access !== "public");
	const needingFactor = restricted.filter(([, meta]) => meta.access !== "authed");

	it.each(restricted)("%s refuses a signed-out caller", async (path) => {
		expect(await outcome(procedureOf(callerFor(null), path)({}))).toBe("UNAUTHORIZED");
	});

	it.each(needingFactor)("%s refuses a session without a second factor", async (path) => {
		const caller = callerFor(session(null));
		expect(await outcome(procedureOf(caller, path)({ organizationId: "org-probe" }))).toBe(
			"MFA_REQUIRED",
		);
	});

	it.each(
		restricted.filter(([, meta]) => meta.access === "member" || meta.access === "platformAdmin"),
	)("%s refuses a non-member or a non-administrator", async (path) => {
		const caller = callerFor(session(new Date()));
		expect(await outcome(procedureOf(caller, path)({ organizationId: "org-probe" }))).toBe(
			"FORBIDDEN",
		);
	});

	it.each(Object.entries(EXPECTED).filter(([, meta]) => meta.access === "public"))(
		"%s never asks a patient to sign in",
		async (path) => {
			const result = await outcome(procedureOf(callerFor(null), path)(undefined));
			expect(["UNAUTHORIZED", "MFA_REQUIRED"]).not.toContain(result);
		},
	);
});
