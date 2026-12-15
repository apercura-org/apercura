/** Paths of the practitioner space (without locale prefix). */
export const PRO_ROUTES = {
	signIn: "/pro/connexion",
	challenge: "/pro/connexion/verification",
	signUp: "/pro/inscription",
	verifyEmail: "/pro/verification-email",
	security: "/pro/securite",
	home: "/pro/tableau-de-bord",
	claimStart: "/pro/revendiquer",
	claimEmail: "/pro/revendication-email",
	onboarding: "/pro/bienvenue",
	pageEditor: "/pro/page",
	schedule: "/pro/horaires",
	stats: "/pro/statistiques",
	share: "/pro/partager",
	sharePoster: "/pro/partager/affiche",
	today: "/pro/aujourdhui",
	agenda: "/pro/agenda",
	agendaSettings: "/pro/agenda/reglages",
	accessLog: "/pro/agenda/journal",
	team: "/pro/equipe",
	notifications: "/pro/notifications",
	notificationsUnsubscribe: "/pro/notifications/desabonnement",
	adminClaims: "/pro/admin/revendications",
	adminReports: "/pro/admin/signalements",
	adminContacts: "/pro/admin/contacts",
} as const;

export type ProRoute = (typeof PRO_ROUTES)[keyof typeof PRO_ROUTES];
