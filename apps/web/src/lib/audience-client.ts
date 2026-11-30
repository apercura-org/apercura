import type { SuggestionType } from "./audience";

/**
 * Counts an audience event from a client component (~/lib/audience). Hands it to `/pulse.js`,
 * queued until it loads; when the measurement is off, or the browser asks not to be tracked, the
 * tracker is absent or ignores it and nothing is sent. Most events need no call: the tracker
 * counts phone clicks, `data-pulse` elements and search forms sent by itself.
 */
export function countSuggestion(type: string) {
	const kind = type.split(":")[0] as SuggestionType;
	const w = window as Window & { pulseq?: { push(args: unknown[]): void } };
	w.pulseq ??= [];
	w.pulseq.push(["suggestion", { type: kind }]);
}
