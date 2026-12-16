/** What is read of one organization, as far as it matters here. */
interface AgendaRead {
	isPending: boolean;
	isError: boolean;
	/** Failures of the attempt under way, retries included. */
	failureCount: number;
	/** Attempts given up so far. */
	errorUpdateCount: number;
}

/**
 * One answer out of several organizations'. Only the first one, whose page it is, can fail the
 * whole: an agenda a structure runs that cannot be read is named (`unread`) next to what could,
 * from its first failure on and until it can be, whatever is being tried again meanwhile.
 */
export function readTogether(results: readonly AgendaRead[], organizationIds: readonly string[]) {
	const [own, ...hosted] = results;
	const failing = (result: AgendaRead) =>
		result.isError ||
		(result.isPending && (result.failureCount > 0 || result.errorUpdateCount > 0));
	return {
		isPending:
			own?.isPending === true || hosted.some((result) => result.isPending && !failing(result)),
		isError: own?.isError === true,
		unread: organizationIds.slice(1).filter((_, index) => {
			const result = hosted[index];
			return result !== undefined && failing(result);
		}),
	};
}
