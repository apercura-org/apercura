import { createTRPCRouter } from "../init";
import { accountRouter } from "./account";
import { adminRouter } from "./admin";
import { agendaRouter } from "./agenda";
import { announcementsRouter } from "./announcements";
import { auditRouter } from "./audit";
import { billingRouter } from "./billing";
import { bookingRouter } from "./booking";
import { calendarRouter } from "./calendar";
import { calendarSyncRouter } from "./calendar-sync";
import { claimLettersRouter } from "./claim-letters";
import { claimsRouter } from "./claims";
import { gdprRouter } from "./gdpr";
import { healthRouter } from "./health";
import { homeRoundsRouter } from "./home-rounds";
import { locumRouter } from "./locum";
import { locumHandoverRouter } from "./locum-handover";
import { messagingRouter } from "./messaging";
import { newPatientAlertsRouter } from "./new-patient-alerts";
import { notificationsRouter } from "./notifications";
import { openingsRouter } from "./openings";
import { practiceSiteRouter } from "./practice-site";
import { practitionerContactRouter } from "./practitioner-contact";
import { proApiRouter } from "./pro-api";
import { profileRouter } from "./profile";
import { scheduleRouter } from "./schedule";
import { searchRouter } from "./search";
import { smsRouter } from "./sms";
import { statsRouter } from "./stats";
import { structureAgendasRouter } from "./structure-agendas";
import { structuresRouter } from "./structures";
import { teamRouter } from "./team";
import { teleconsultationRouter } from "./teleconsultation";
import { territoriesRouter } from "./territories";
import { voiceRouter } from "./voice";

export const appRouter = createTRPCRouter({
	health: healthRouter,
	account: accountRouter,
	search: searchRouter,
	booking: bookingRouter,
	agenda: agendaRouter,
	calendar: calendarRouter,
	calendarSync: calendarSyncRouter,
	sms: smsRouter,
	homeRounds: homeRoundsRouter,
	teleconsultation: teleconsultationRouter,
	team: teamRouter,
	audit: auditRouter,
	notifications: notificationsRouter,
	claims: claimsRouter,
	claimLetters: claimLettersRouter,
	profile: profileRouter,
	practiceSite: practiceSiteRouter,
	schedule: scheduleRouter,
	announcements: announcementsRouter,
	structures: structuresRouter,
	structureAgendas: structureAgendasRouter,
	gdpr: gdprRouter,
	practitionerContact: practitionerContactRouter,
	stats: statsRouter,
	locum: locumRouter,
	locumHandover: locumHandoverRouter,
	openings: openingsRouter,
	messaging: messagingRouter,
	proApi: proApiRouter,
	billing: billingRouter,
	newPatientAlerts: newPatientAlertsRouter,
	territories: territoriesRouter,
	voice: voiceRouter,
	admin: adminRouter,
});

export type AppRouter = typeof appRouter;
