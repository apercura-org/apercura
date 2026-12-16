import { SYNC_LIMITS } from "../config";
import { CalendarSyncError } from "../errors";
import type { ExternalCalendar } from "../provider";
import { accountApi } from "./api";
import type { AccountProvider } from "./config";
import { applyChanges, busyOf, type CalendarState, type SyncState, stateKey } from "./state";
import type { AccessToken } from "./tokens";

/** What a link to a Google or Microsoft account keeps encrypted. */
export interface AccountSecret {
	provider: AccountProvider;
	refreshToken: string;
	/** Reused until it ends: an hour, so several readings. */
	accessToken: string | null;
	accessExpiresAt: number;
	/** The person also allowed writing. */
	canWrite: boolean;
	/** Identifiers of the calendars read. */
	read: string[];
	/** The calendar this application created to write to, whether writing is on or not. */
	write: string | null;
}

/** The calendars chosen in an account: read together, the appointments written to ours alone. */
export function accountCalendar(secret: AccountSecret, token: AccessToken): ExternalCalendar {
	const api = accountApi(secret.provider, token);
	const { write } = secret;
	return {
		read: async ({ window, horizonMs, knownState, ownEvents, deadlineMs }) => {
			const known = parseState(knownState);
			const own = await ownEvents();
			const state: SyncState = {};
			let changed = false;
			for (const id of secret.read.slice(0, SYNC_LIMITS.maxCollections)) {
				const key = stateKey(id);
				const before = known[key];
				const request = { window, ownEvents: own, deadlineMs };
				// What is read is fixed by the first reading: past its end, it starts again.
				const next =
					before && before.untilMs >= horizonMs
						? await api.changes(id, { ...request, cursor: before.cursor })
						: null;
				if (before && next) {
					changed ||= next.changes.length > 0;
					state[key] = {
						...applyChanges(before, next.changes, window.fromMs),
						cursor: next.cursor,
						untilMs: before.untilMs,
					};
					continue;
				}
				const whole = await api.changes(id, { ...request, cursor: null });
				if (!whole) throw new CalendarSyncError("SYNC_UNREACHABLE");
				changed = true;
				state[key] = {
					...applyChanges(null, whole.changes, window.fromMs),
					cursor: whole.cursor,
					untilMs: window.untilMs,
				};
			}
			// The same calendars, and nothing new in them: the times stored are still right.
			const same = !changed && Object.keys(known).every((key) => key in state);
			return {
				tag: null,
				busy: same && knownState !== null ? null : busyOf(state, window),
				state: JSON.stringify(state),
				untilMs: Math.min(
					window.untilMs,
					...Object.values(state).map((calendar) => calendar.untilMs),
				),
			};
		},
		put: write ? (event) => api.put(write, event) : null,
		remove: write ? (appointmentId) => api.remove(write, appointmentId) : null,
	};
}

/** Written by {@link accountCalendar}, so trusted; one that cannot be read is read again. */
function parseState(text: string | null): Record<string, CalendarState | undefined> {
	if (text === null) return {};
	try {
		return JSON.parse(text) as SyncState;
	} catch {
		return {};
	}
}
