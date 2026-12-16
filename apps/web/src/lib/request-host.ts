/**
 * Host as the visitor typed it. Behind trusted proxies (TRUSTED_PROXY_COUNT > 0) the forwarded
 * host wins; otherwise the Host header.
 */
export function requestHost(headers: Headers): string | null {
	const trusted = Number(process.env.TRUSTED_PROXY_COUNT ?? 0) > 0;
	const forwarded = trusted ? headers.get("x-forwarded-host")?.split(",")[0]?.trim() : null;
	return forwarded || headers.get("host");
}
