/**
 * The messages the practitioner space's client components read, by page: each page passes its
 * entry to `<ProShell>` or `<AuthFrame>`, which serialize only those namespaces into the page
 * (never the whole catalogue, with its legal pages). `pro-messages.test.ts` checks every page
 * lists what the client components it renders read.
 */
export const PRO_MESSAGES = {
	/** The signed-in header: the sign-out button and the bell. `<ProShell>` adds it to every page's. */
	shell: ["auth.common", "Notifications.bell"],
	signIn: ["auth"],
	signUp: ["auth"],
	challenge: ["auth"],
	security: ["auth"],
	verifyEmail: [],
	claimEmail: ["Claim.emailLink"],
	claimStart: ["Claim"],
	claim: ["Claim"],
	invitation: ["Invitation"],
	onboarding: ["Onboarding"],
	pageEditor: ["Editor", "Profile", "Practitioner", "PractitionerPage", "Site", "taxonomy"],
	schedule: ["ScheduleEditor", "Schedule", "Editor"],
	practiceSite: ["PracticeSiteEditor", "Editor"],
	share: ["Share", "Site.theme"],
	today: ["Agenda.common", "Agenda.today", "Agenda.add", "Agenda.entry"],
	agenda: ["Agenda.common", "Agenda.week", "Agenda.add", "Agenda.entry"],
	agendaSettings: ["Agenda.common", "Agenda.settings"],
	accessLog: ["Agenda.common", "Agenda.log"],
	notifications: [
		"Notifications.list",
		"Notifications.settings",
		"Notifications.device",
		"Notifications.topics",
	],
	team: ["Team", "Agenda.common", "auth.roles", "LocumHandover.team"],
	structures: ["Structures", "Agenda.common"],
	structurePage: ["Structures", "Editor", "Profile", "Agenda.common"],
	locum: ["Locum", "Agenda.common"],
	locumContract: [
		"Locum.common",
		"Locum.errors",
		"LocumContract.form",
		"LocumContract.view",
		"Agenda.common",
		"auth.errors",
	],
	openings: [
		"Openings",
		"Locum.common",
		"Locum.errors",
		"Agenda.common",
		"Messaging.opening",
		"Messaging.errors",
	],
	messages: ["Messaging", "Locum.messages", "Locum.common", "Locum.errors", "Agenda.common"],
	locumHandover: ["LocumHandover", "Locum", "Agenda.common"],
	adminClaim: ["Admin.claim"],
	adminLicence: ["Admin.licence"],
	adminReports: ["Admin.reports"],
	adminContacts: ["Admin.contacts"],
} as const satisfies Record<string, readonly string[]>;
