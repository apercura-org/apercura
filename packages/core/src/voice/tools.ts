/*
 * What the model may ask for. The definitions are stable for a whole call (the permissions do not
 * change during it), so providers can cache them; what is allowed at a given moment is decided
 * when a tool runs, by the state of the call, never by leaving a definition out.
 */

export const VOICE_TOOLS = [
	"practice_facts",
	"free_times",
	"hold_time",
	"release_time",
	"book_appointment",
	"cancel_appointment",
	"take_message",
	"request_home_visit",
	"transfer_call",
	"report_emergency",
	"end_call",
] as const;
export type VoiceToolName = (typeof VOICE_TOOLS)[number];

export function isVoiceTool(name: string): name is VoiceToolName {
	return (VOICE_TOOLS as readonly string[]).includes(name);
}

/** What the practice lets its assistant do. Giving the page's facts needs no permission. */
export interface VoicePermissions {
	book: boolean;
	cancel: boolean;
	message: boolean;
	homeVisit: boolean;
	/** The practice gave a number to transfer calls to. */
	transfer: boolean;
}

/** A tool as both providers describe one: a name, a description, a JSON Schema. */
export interface ToolDefinition {
	name: VoiceToolName;
	description: string;
	parameters: {
		type: "object";
		properties: Record<string, { type: string; description: string; enum?: readonly string[] }>;
		required: string[];
		additionalProperties: false;
	};
}

const define = (
	name: VoiceToolName,
	description: string,
	properties: ToolDefinition["parameters"]["properties"] = {},
	optional: readonly string[] = [],
): ToolDefinition => ({
	name,
	description,
	parameters: {
		type: "object",
		properties,
		required: Object.keys(properties).filter((key) => !optional.includes(key)),
		additionalProperties: false,
	},
});

const text = (description: string) => ({ type: "string", description });

const DEFINITIONS: Record<VoiceToolName, ToolDefinition> = {
	practice_facts: define(
		"practice_facts",
		"The practice's public facts: places, access, opening hours, absences, whether new patients are taken, fees, means of payment, languages, and the kinds of appointment. Call it before answering any question about the practice. What it does not say is not known.",
	),
	free_times: define(
		"free_times",
		"Free times for one kind of appointment at one place. The ids come from practice_facts.",
		{
			calendar_id: text("The place's calendar_id, from practice_facts."),
			type_id: text("The kind of appointment's type_id, from practice_facts."),
			from: text("First day to look at, YYYY-MM-DD. Left out: today."),
			new_patient: {
				type: "boolean",
				description: "Whether this is the person's first visit with this practitioner.",
			},
		},
		["from"],
	),
	hold_time: define(
		"hold_time",
		"Holds one free time for a few minutes and reads it back to the caller, who must then say yes. Call it once the caller has chosen a time and given the patient's first and last names.",
		{
			calendar_id: text("The place's calendar_id."),
			type_id: text("The kind of appointment's type_id."),
			starts_at: text("starts_at of the chosen time, copied from free_times."),
			first_name: text("The patient's first name, as the caller says it."),
			last_name: text("The patient's last name, as the caller says or spells it."),
			phone: text("A number to call back, when the caller gives another one than theirs."),
			new_patient: {
				type: "boolean",
				description: "Whether this is the person's first visit with this practitioner.",
			},
		},
		["phone"],
	),
	release_time: define(
		"release_time",
		"Gives the held time back when the caller says no or wants another one.",
	),
	book_appointment: define(
		"book_appointment",
		"Books the held time. Only once the caller has answered yes to the time that was read back. The confirmation and the cancellation code are spoken for you.",
	),
	cancel_appointment: define(
		"cancel_appointment",
		"Cancels an appointment taken by this assistant. Needs its date, its time and the six-digit code given when it was booked. Without the code, take a message or transfer the call.",
		{
			date: text("The appointment's date, YYYY-MM-DD."),
			time: text("The appointment's time, HH:MM, on a 24-hour clock."),
			code: text("The six digits the caller gives."),
		},
	),
	take_message: define(
		"take_message",
		"Leaves a message for the practice. Ask for a name and for what the message is; do not ask for medical details.",
		{
			name: text("Who leaves the message."),
			phone: text("A number to call back, when the caller gives another one than theirs."),
			message: text("The message, in the caller's own words, short."),
		},
		["phone"],
	),
	request_home_visit: define(
		"request_home_visit",
		"Passes on a request for a home visit. It promises nothing: the practice decides and calls back.",
		{
			name: text("The patient's name."),
			phone: text("A number to call back, when the caller gives another one than theirs."),
			address: text("Where the visit would be: street and town."),
			message: text("What the caller wants the practice to know, short."),
		},
		["phone"],
	),
	transfer_call: define(
		"transfer_call",
		"Transfers the call to the practice. Use it when the caller asks for a person, or when you cannot help.",
	),
	report_emergency: define(
		"report_emergency",
		"Stops the call and tells the caller to call 15 or 112. Use it at the slightest doubt about someone's life or safety. Do not ask questions first.",
	),
	end_call: define("end_call", "Says goodbye and ends the call, once the caller has finished."),
};

const NEEDS: Partial<Record<VoiceToolName, keyof VoicePermissions>> = {
	free_times: "book",
	hold_time: "book",
	release_time: "book",
	book_appointment: "book",
	cancel_appointment: "cancel",
	take_message: "message",
	request_home_visit: "homeVisit",
	transfer_call: "transfer",
};

export function toolAllowed(name: VoiceToolName, permissions: VoicePermissions): boolean {
	const needed = NEEDS[name];
	return needed === undefined || permissions[needed];
}

/** The tools of a call, always in the same order. */
export function toolsFor(permissions: VoicePermissions): ToolDefinition[] {
	return VOICE_TOOLS.filter((name) => toolAllowed(name, permissions)).map(
		(name) => DEFINITIONS[name],
	);
}
