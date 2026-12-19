import "server-only";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import {
	account,
	calendarLinks,
	claimChecks,
	claimDocuments,
	claims,
	member,
	notificationPreferences,
	notifications,
	organization,
	passkey,
	practitionerProfiles,
	practitioners,
	pushSubscriptions,
	session,
	smsSettings,
	user,
} from "@apercura/db/schema";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { recordAudit } from "../audit";
import { closeBilling, exportBilling } from "../billing/lifecycle";
import { closeOrganization, finalizeClosures } from "../booking/closure";
import { revokeOrganizationFeeds } from "../booking/feeds";
import { messagesWrittenBy } from "../booking/patient-messages";
import { exportLetters } from "../claims/letters/service";
import { takeLicenceDocuments } from "../locum/licence-lifecycle";
import { eraseLocumProfile, exportLocum } from "../locum/lifecycle";
import { eraseAuthor } from "../locum/message-lifecycle";
import { exportMessaging, leaveMessaging } from "../messaging/lifecycle";
import { exportOpenings } from "../openings/lifecycle";
import { releasePage } from "../profile/release";
import type { StorageDriver } from "../storage";
import { handOverStructure } from "../structures/service";
import { exportAssistants } from "../voice/lifecycle";

/**
 * A JSON copy of everything the platform holds about the account (GDPR art.
 * 15 and 20): profile, sign-in methods (never their secrets), sessions,
 * memberships and organizations, claims with their checks, document metadata and letters, the page
 * content, opening hours, statements about new patients, absences and web site of
 * the practitioners and structures it owns, the links between them, the calendars linked to its
 * agendas and their busy times (never their address or password), what its practices chose for the
 * reminders by text message, the settings of its phone assistants, its replacements on both sides
 * (as a locum and as a practice), its messages to colleagues, the messages it wrote to patients in
 * its practices (never theirs, nor who they are), the paid services of its practices and their
 * usage, and its notifications, their channels and devices (never a device's address or keys).
 */
export async function exportAccount(db: Database, userId: string, headers?: Headers) {
	const [person] = await db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			emailVerified: user.emailVerified,
			locale: user.locale,
			twoFactorEnabled: user.twoFactorEnabled,
			createdAt: user.createdAt,
			updatedAt: user.updatedAt,
		})
		.from(user)
		.where(eq(user.id, userId));
	const signIn = await db
		.select({ providerId: account.providerId, createdAt: account.createdAt })
		.from(account)
		.where(eq(account.userId, userId));
	const passkeys = await db
		.select({ name: passkey.name, deviceType: passkey.deviceType, createdAt: passkey.createdAt })
		.from(passkey)
		.where(eq(passkey.userId, userId));
	const sessions = await db
		.select({
			createdAt: session.createdAt,
			updatedAt: session.updatedAt,
			expiresAt: session.expiresAt,
			userAgent: session.userAgent,
			mfaMethod: session.mfaMethod,
		})
		.from(session)
		.where(eq(session.userId, userId));
	const memberships = await db
		.select({
			organizationId: organization.id,
			organization: organization.name,
			role: member.role,
			since: member.createdAt,
		})
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.where(eq(member.userId, userId));
	const claimRows = await db
		.select({
			id: claims.id,
			rpps: practitioners.nationalId,
			status: claims.status,
			contest: claims.contest,
			createdAt: claims.createdAt,
			submittedAt: claims.submittedAt,
			verifiedAt: claims.verifiedAt,
			decidedAt: claims.decidedAt,
			decisionReason: claims.decisionReason,
		})
		.from(claims)
		.innerJoin(practitioners, eq(practitioners.id, claims.practitionerId))
		.where(eq(claims.userId, userId));
	const claimIds = claimRows.map((row) => row.id);
	const checks = claimIds.length
		? await db
				.select({
					claimId: claimChecks.claimId,
					method: claimChecks.method,
					status: claimChecks.status,
					passedAt: claimChecks.passedAt,
				})
				.from(claimChecks)
				.where(inArray(claimChecks.claimId, claimIds))
		: [];
	const documents = claimIds.length
		? await db
				.select({
					claimId: claimDocuments.claimId,
					kind: claimDocuments.kind,
					contentType: claimDocuments.contentType,
					byteSize: claimDocuments.byteSize,
					createdAt: claimDocuments.createdAt,
					purgeAfter: claimDocuments.purgeAfter,
					purgedAt: claimDocuments.purgedAt,
				})
				.from(claimDocuments)
				.where(inArray(claimDocuments.claimId, claimIds))
		: [];
	const letters = await exportLetters(db, claimIds);
	const ownedOrgs = memberships.filter((item) => item.role.split(",").includes("owner"));
	const pages = ownedOrgs.length
		? await db
				.select({
					rpps: practitioners.nationalId,
					slug: practitioners.slug,
					profile: practitionerProfiles,
					openingHours: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object('siteId', h.site_id, 'hours', h.hours,
							'byAppointmentOnly', h.by_appointment_only,
							'closesOnHolidays', h.closes_on_holidays, 'note', h.note,
							'updatedAt', h.updated_at,
							'exceptions', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', e.day,
									'ranges', e.ranges, 'note', e.note, 'createdAt', e.created_at,
									'updatedAt', e.updated_at) ORDER BY e.day), '[]'::jsonb)
								FROM directory.practitioner_hours_exceptions e
								WHERE e.practitioner_id = h.practitioner_id AND e.site_id = h.site_id))
							ORDER BY h.site_id), '[]'::jsonb)
						FROM directory.practitioner_opening_hours h
						WHERE h.practitioner_id = ${practitioners.id})`,
					newPatients: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object('siteId', n.site_id, 'status', n.status,
							'asFamilyDoctor', n.as_family_doctor, 'confirmedAt', n.confirmed_at,
							'createdAt', n.created_at) ORDER BY n.site_id), '[]'::jsonb)
						FROM directory.practitioner_new_patients n
						WHERE n.practitioner_id = ${practitioners.id})`,
					absences: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object('siteId', x.site_id,
							'startsOn', x.starts_on, 'endsOn', x.ends_on, 'note', x.note,
							'blocksBooking', x.blocks_booking, 'createdAt', x.created_at,
							'updatedAt', x.updated_at) ORDER BY x.starts_on, x.id), '[]'::jsonb)
						FROM directory.practitioner_absences x
						WHERE x.practitioner_id = ${practitioners.id})`,
					announcements: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'title', x.title,
							'body', x.body, 'startsOn', x.starts_on, 'endsOn', x.ends_on, 'pinned', x.pinned,
							'createdAt', x.created_at, 'updatedAt', x.updated_at)
							ORDER BY x.starts_on, x.id), '[]'::jsonb)
						FROM directory.practitioner_announcements x
						WHERE x.practitioner_id = ${practitioners.id})`,
					structureLinks: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object(
							'structure', st.last_name, 'finess', st.national_id,
							'professional', concat_ws(' ', pro.first_name, pro.last_name),
							'rpps', pro.national_id, 'status', l.status, 'invitedAt', l.invited_at,
							'answeredAt', l.answered_at) ORDER BY l.invited_at, l.id), '[]'::jsonb)
						FROM directory.structure_professionals l
						JOIN directory.practitioners st ON st.id = l.structure_id
						JOIN directory.practitioners pro ON pro.id = l.practitioner_id
						WHERE ${practitioners.id} IN (l.structure_id, l.practitioner_id))`,
					structureAgendas: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object(
							'structure', st.last_name, 'finess', st.national_id,
							'professional', concat_ws(' ', pro.first_name, pro.last_name),
							'rpps', pro.national_id, 'status', h.status, 'requestedBy', h.requested_by,
							'requestedAt', h.requested_at, 'answeredAt', h.answered_at,
							'endedAt', h.ended_at) ORDER BY h.requested_at, h.id), '[]'::jsonb)
						FROM care.structure_agendas h
						JOIN directory.practitioners st ON st.id = h.structure_id
						JOIN directory.practitioners pro ON pro.id = h.practitioner_id
						WHERE ${practitioners.id} IN (h.structure_id, h.practitioner_id))`,
					site: sql<unknown>`(
						SELECT to_jsonb(s) - 'practitioner_id' - 'organization_id' - 'user_id'
						FROM directory.practice_sites s
						WHERE s.practitioner_id = ${practitioners.id})`,
				})
				.from(practitioners)
				.leftJoin(practitionerProfiles, eq(practitionerProfiles.practitionerId, practitioners.id))
				.where(
					inArray(
						practitioners.ownerOrgId,
						ownedOrgs.map((item) => item.organizationId),
					),
				)
		: [];
	const told = await db
		.select({
			topic: notifications.topic,
			kind: notifications.kind,
			params: notifications.params,
			path: notifications.path,
			createdAt: notifications.createdAt,
			readAt: notifications.readAt,
		})
		.from(notifications)
		.where(eq(notifications.userId, userId))
		.orderBy(notifications.createdAt);
	const channels = await db
		.select({
			topic: notificationPreferences.topic,
			email: notificationPreferences.email,
			push: notificationPreferences.push,
			updatedAt: notificationPreferences.updatedAt,
		})
		.from(notificationPreferences)
		.where(eq(notificationPreferences.userId, userId));
	// Never the endpoint nor the keys: they let anyone write to the device.
	const devices = await db
		.select({
			label: pushSubscriptions.label,
			createdAt: pushSubscriptions.createdAt,
			lastUsedAt: pushSubscriptions.lastUsedAt,
		})
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId));
	// Never the address nor the credentials: they open the whole calendar.
	const ownCalendars = ownedOrgs.length
		? await db
				.select({
					provider: calendarLinks.provider,
					writesAppointments: calendarLinks.writeEnabled,
					writesReason: calendarLinks.writeReason,
					lastReadAt: calendarLinks.lastSyncedAt,
					createdAt: calendarLinks.createdAt,
					busyTimes: sql<unknown[]>`(
						SELECT coalesce(jsonb_agg(jsonb_build_object('startsAt', b.starts_at,
							'endsAt', b.ends_at) ORDER BY b.starts_at), '[]'::jsonb)
						FROM care.calendar_busy b
						WHERE b.link_id = ${calendarLinks.id})`,
				})
				.from(calendarLinks)
				.where(
					inArray(
						calendarLinks.organizationId,
						ownedOrgs.map((item) => item.organizationId),
					),
				)
		: [];
	const reminderSettings = ownedOrgs.length
		? await db
				.select({
					enabled: smsSettings.enabled,
					delayHours: smsSettings.delayHours,
					monthlyCap: smsSettings.monthlyCap,
					updatedAt: smsSettings.updatedAt,
				})
				.from(smsSettings)
				.where(
					inArray(
						smsSettings.organizationId,
						ownedOrgs.map((item) => item.organizationId),
					),
				)
		: [];
	const locum = await exportLocum(db, {
		userId,
		ownedOrganizationIds: ownedOrgs.map((item) => item.organizationId),
	});
	const openings = await exportOpenings(db, {
		userId,
		ownedOrganizationIds: ownedOrgs.map((item) => item.organizationId),
	});
	const messaging = await exportMessaging(db, userId);
	const messagesToPatients: Awaited<ReturnType<typeof messagesWrittenBy>> = [];
	for (const { organizationId } of memberships) {
		messagesToPatients.push(...(await messagesWrittenBy(db, organizationId, userId)));
	}
	const billing = await exportBilling(db, {
		ownedOrganizationIds: ownedOrgs.map((item) => item.organizationId),
	});
	const phoneAssistants = await exportAssistants(
		db,
		ownedOrgs.map((item) => item.organizationId),
	);
	await recordAudit(db, {
		actor: userId,
		action: "account.export",
		subjectType: "user",
		subjectId: userId,
		headers,
	});
	return {
		exportedAt: new Date().toISOString(),
		account: person ?? null,
		signInMethods: signIn,
		passkeys,
		sessions,
		memberships,
		claims: claimRows.map((claim) => ({
			...claim,
			checks: checks.filter((check) => check.claimId === claim.id),
			documents: documents.filter((document) => document.claimId === claim.id),
			letters: letters.filter((letter) => letter.claimId === claim.id),
		})),
		pages,
		notifications: told,
		notificationPreferences: channels,
		notificationDevices: devices,
		ownCalendars,
		messagesToPatients,
		smsReminders: reminderSettings,
		locum,
		openings,
		messaging,
		billing,
		phoneAssistants,
	};
}

export class AccountError extends Error {
	constructor(readonly code: "HAS_TEAM" | "LAST_ADMIN" | "NO_SUCH_MEMBER") {
		super(code);
		this.name = "AccountError";
	}
}

export type PracticeOutcome =
	/** The practice is deleted with the account; its members lose access. */
	| { kind: "close" }
	/** Another member becomes the owner and keeps the practice. */
	| { kind: "transfer"; memberUserId: string };

/**
 * What deleting the account would do to each practice it owns: nothing to
 * decide when it is the only member; otherwise close the practice or hand it
 * to another member.
 */
export async function deletionPlan(db: Database, userId: string) {
	const owned = await db.$client<
		{
			organizationId: string;
			name: string;
			practitionerId: number | null;
			/** A structure handed over keeps its page as it is; a practitioner's page is theirs alone. */
			isStructure: boolean;
			others: number;
		}[]
	>`
		SELECT o.id AS "organizationId", o.name, p.id AS "practitionerId",
			coalesce(p.id_scheme = ${FR_FINESS_SCHEME}, false) AS "isStructure",
			(SELECT count(*)::integer FROM directory.member x
				WHERE x.organization_id = o.id AND x.user_id <> ${userId}) AS others
		FROM directory.member m
		JOIN directory.organization o ON o.id = m.organization_id
		LEFT JOIN directory.practitioners p ON p.owner_org_id = o.id
		WHERE m.user_id = ${userId} AND m.role LIKE '%owner%'
		ORDER BY o.name
	`;
	const teams = await Promise.all(
		owned
			.filter((item) => item.others > 0)
			.map(async (item) => ({
				organizationId: item.organizationId,
				members: await db
					.select({ userId: user.id, name: user.name, email: user.email, role: member.role })
					.from(member)
					.innerJoin(user, eq(user.id, member.userId))
					.where(and(eq(member.organizationId, item.organizationId), ne(member.userId, userId))),
			})),
	);
	return owned.map((item) => ({
		...item,
		members: teams.find((team) => team.organizationId === item.organizationId)?.members ?? [],
	}));
}

/**
 * Deletes the account (GDPR art. 17). Rules:
 * - a practice the account owns alone is closed;
 * - a practice with other members is closed or handed to one of them, as
 *   the caller chose (no choice: refused with HAS_TEAM);
 * - closing a practice (`booking/closure.ts`) cancels its upcoming
 *   appointments and tells their patients, revokes its calendar feeds and
 *   removes its team at once; its booking data, data keys and the
 *   organization are deleted once the cancellation emails are out (right
 *   away when there are none, otherwise by the jobs, within a day at most);
 * - either way the practitioner's own page goes back to the registry facts:
 *   unclaimed, the owner's content, photo, opening hours, statements about new
 *   patients, absences and web site deleted (the page itself stays, built from open
 *   data, unless the owner removed it);
 * - a structure handed to a member keeps its page, its statements and its professionals, with the
 *   member as its verified owner, and the agendas it runs; one that closes hands what is still to
 *   come in them to the practitioners' own practices;
 * - an agenda a structure runs for the practitioner ends: its patients stay the structure's, which
 *   honours their appointments and is told;
 * - its replacements as a locum: confirmed ones that are not over are cancelled, the profile and
 *   its applications erased; past ones keep the copied names until their own retention. A practice
 *   handed to a member keeps its missions, a closed one loses them;
 * - the messages it wrote to the other side of a replacement lose their text and their author,
 *   whichever side it wrote for; the other side still reads its own;
 * - its answers to openings of other practices are deleted with the account; a closed practice's
 *   openings are withdrawn;
 * - the paid services of its practices end, closed or handed over: their subscriptions are
 *   cancelled by the jobs (`billing/lifecycle.ts`);
 * - claims, student licences and their documents are deleted with the account;
 * - the last platform administrator cannot delete their account.
 * The platform audit log keeps the pseudonymous account id, and the access
 * log of a closed practice stays until its own retention.
 */
export async function deleteAccount(
	db: Database,
	storage: StorageDriver,
	input: {
		userId: string;
		practices: Record<string, PracticeOutcome>;
		headers?: Headers;
		/** Injected by tests; defaults to the current time. */
		nowMs?: number;
	},
) {
	const nowMs = input.nowMs ?? Date.now();
	const plan = await deletionPlan(db, input.userId);
	for (const practice of plan) {
		if (practice.others > 0 && !input.practices[practice.organizationId]) {
			throw new AccountError("HAS_TEAM");
		}
	}
	const objects: string[] = [];
	const practitionerIds: number[] = [];
	let namedOn: number[] = [];
	const closed = new Set<string>();
	await db.transaction(async (tx) => {
		const [self] = await tx
			.select({ isPlatformAdmin: user.isPlatformAdmin })
			.from(user)
			.where(eq(user.id, input.userId));
		if (self?.isPlatformAdmin) {
			const [admins] = await tx.execute<{ n: number }>(
				sql`SELECT count(*)::integer AS n FROM directory."user" WHERE is_platform_admin`,
			);
			if ((admins?.n ?? 0) <= 1) throw new AccountError("LAST_ADMIN");
		}
		for (const practice of plan) {
			// The practice first: closing it takes the practitioners' booking locks before any
			// other row of theirs is touched.
			const outcome = input.practices[practice.organizationId] ?? { kind: "close" };
			if (outcome.kind === "transfer" && practice.isStructure && practice.practitionerId) {
				const promoted = await handOverStructure(tx, {
					structureId: practice.practitionerId,
					organizationId: practice.organizationId,
					fromUserId: input.userId,
					toUserId: outcome.memberUserId,
				});
				if (!promoted) throw new AccountError("NO_SUCH_MEMBER");
				// The agendas it runs go on with the team; the leaving owner's feed links do not.
				await revokeOrganizationFeeds(tx, practice.organizationId);
				continue;
			}
			if (outcome.kind === "transfer") {
				const promoted = await tx
					.update(member)
					.set({ role: "owner" })
					.where(
						and(
							eq(member.organizationId, practice.organizationId),
							eq(member.userId, outcome.memberUserId),
							ne(member.userId, input.userId),
						),
					)
					.returning({ id: member.id });
				if (promoted.length === 0) throw new AccountError("NO_SUCH_MEMBER");
				// The leaving owner's feed links must not outlive their account.
				await revokeOrganizationFeeds(tx, practice.organizationId);
				// Nor may their card go on paying: the new owner subscribes in their own name.
				await closeBilling(tx, { organizationId: practice.organizationId, nowMs });
			} else if (!closed.has(practice.organizationId)) {
				closed.add(practice.organizationId);
				const { returned } = await closeOrganization(tx, {
					organizationId: practice.organizationId,
					actor: `user:${input.userId}`,
					nowMs,
				});
				practitionerIds.push(...returned);
				await recordAudit(tx, {
					actor: input.userId,
					action: "organization.close",
					subjectType: "organization",
					subjectId: practice.organizationId,
					headers: input.headers,
				});
			}
			if (practice.practitionerId) {
				practitionerIds.push(practice.practitionerId);
				const photoKey = await releasePage(tx, practice.practitionerId);
				if (photoKey) objects.push(photoKey);
			}
		}
		const documents = await tx.execute<{ storage_key: string }>(sql`
			SELECT d.storage_key FROM directory.claim_documents d
			JOIN directory.claims c ON c.id = d.claim_id
			WHERE c.user_id = ${input.userId} AND d.purged_at IS NULL
		`);
		objects.push(...[...documents].map((row) => row.storage_key));
		await recordAudit(tx, {
			actor: input.userId,
			action: "account.delete",
			subjectType: "user",
			subjectId: input.userId,
			headers: input.headers,
		});
		// After the practices: their missions are locked before the person's own profile.
		({ practitionerIds: namedOn } = await eraseLocumProfile(tx, {
			userId: input.userId,
			cause: "account_closed",
			nowMs,
		}));
		await eraseAuthor(tx, input.userId);
		await leaveMessaging(tx, input.userId);
		objects.push(...(await takeLicenceDocuments(tx, input.userId)));
		// Sessions, sign-in methods, memberships, claims, licences, checks and documents cascade.
		await tx.delete(user).where(eq(user.id, input.userId));
	});
	// Practices with no email left to send go at once; the others with the jobs.
	if (closed.size > 0) {
		await finalizeClosures(db, nowMs, [...closed]).catch((error: unknown) => {
			console.error("Practice closure left to the scheduled jobs:", error);
		});
	}
	for (const key of objects) await storage.delete(key).catch(() => undefined);
	return { practitionerIds, namedOn };
}
