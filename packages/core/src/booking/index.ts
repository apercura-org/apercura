export {
	isInServiceArea,
	isInseeCode,
	MAX_HOME_ADDRESS_LENGTH,
	MAX_SERVICE_AREA,
	MAX_TRAVEL_MIN,
	normalizeHomeAddress,
	normalizeServiceArea,
} from "./home-visit";
export { type Interval, subtractIntervals, unionIntervals } from "./intervals";
export {
	ACTIVE_STATUSES,
	type AppointmentStatus,
	bookingNoticeMin,
	CANCELLATION_GRACE_MS,
	COMPLETION_DELAY_MS,
	createHold,
	createPracticeEntry,
	type ExpiryReason,
	effectiveStatus,
	HOLD_DURATION_MS,
	type LifecycleEntry,
	type LifecycleEvent,
	type LifecycleEventType,
	type LifecycleState,
	occupiesSlot,
	PENDING_LEAD_MS,
	PENDING_MAX_MS,
	pendingDeadline,
	type TransitionError,
	type TransitionErrorCode,
	type TransitionResult,
	transition,
} from "./lifecycle";
export {
	messageThreadState,
	PATIENT_MESSAGE_MAX_LENGTH,
	PATIENT_MESSAGES_WINDOW_MS,
	patientMessageText,
} from "./messages";
export {
	appointmentEnd,
	assertOccupancyType,
	type Occupancy,
	type OccupancyType,
	occupancy,
	type TravelRange,
	travelConflict,
} from "./occupancy";
export {
	type AppointmentTypePreset,
	GENERIC_PRESETS,
	homeVisitPresets,
	presetsForSpecialty,
} from "./presets";
export {
	EXACT_ROUND_STOPS,
	planRound,
	proposeRound,
	type RoundLeg,
	type RoundPlan,
	type RoundProposal,
	type RoundProposalInput,
	type RoundStop,
	type TravelTable,
} from "./rounds";
export {
	type ComputeSlotsInput,
	computeSlots,
	isSlotOffered,
	MAX_SLOT_DAYS,
	type SlotQuery,
} from "./slots";
export {
	distanceConflict,
	distanceTravelMin,
	routeTravelMin,
	straightDistanceKm,
	TRAVEL_PACES,
	type TravelBetween,
	type TravelPace,
	type TravelPoint,
} from "./travel";
export type {
	AppointmentType,
	Audience,
	AvailabilityException,
	AvailabilityRule,
	BusyInterval,
	CalendarSettings,
	DaysException,
	TimeException,
	VisitLocation,
} from "./types";
export {
	type DayHalf,
	nextKnownFree,
	planWaitlistAlerts,
	WAITLIST_MAX_ALERTS,
	WAITLIST_WAVE_MS,
	type WaitlistCriteria,
	type WaitlistOffer,
	type WaitlistPerson,
	waitlistStart,
	weekdaysUntil,
} from "./waitlist";
