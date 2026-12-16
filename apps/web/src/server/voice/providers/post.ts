const RETRY_DELAY_MS = 300;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** A request that may succeed if sent again: too many requests, or the server's own failure. */
const isPassing = (status: number) => status === 429 || status >= 500;

/**
 * Sends one JSON request to a model, and once more when the failure may pass. The error names the
 * status only: an error body can quote what the caller said, and errors are logged.
 */
export async function postJson(
	send: Fetch,
	url: string,
	headers: Record<string, string>,
	body: unknown,
	signal: AbortSignal,
): Promise<unknown> {
	const init = () => ({
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify(body),
		redirect: "error" as const,
		signal,
	});
	let response = await send(url, init());
	if (isPassing(response.status)) {
		await response.body?.cancel();
		await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
		response = await send(url, init());
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new Error(`The model's server answered ${response.status}`);
	}
	return response.json();
}
