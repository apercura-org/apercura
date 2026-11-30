import { captureError, flushMonitoring, initMonitoring } from "@apercura/monitoring/node";
import type { Instrumentation } from "next";
import { monitoringPathSegments } from "~/lib/monitoring-paths";

/*
 * Error tracking in the web app (docs/monitoring.md): the Sentry SDK started by
 * instrumentation.ts when SENTRY_DSN is set, and the errors Next.js hands to `onRequestError`
 * (route handlers, server components, server actions, the proxy). tRPC procedures report
 * theirs from the error formatter (~/trpc/init.ts), the browser through
 * /api/monitoring/error. Every report goes through @apercura/monitoring's scrubber, which
 * keeps only the static segments of URLs (~/lib/monitoring-paths).
 */

/** Starts the SDK for the web app; false (and nothing started) without SENTRY_DSN. */
export function startMonitoring(): boolean {
	return initMonitoring({ service: "web", pathSegments: monitoringPathSegments() });
}

/**
 * Next.js's `onRequestError`: the route's pattern (`/[locale]/praticien/[slug]`) as a tag, the
 * method and path of the request (scrubbed), never its headers.
 */
export const reportRequestError: Instrumentation.onRequestError = (error, request, context) => {
	captureError(
		error,
		{
			route: context.routePath,
			route_type: context.routeType,
			router_kind: context.routerKind,
			render_source: "renderSource" in context ? context.renderSource : undefined,
			revalidate_reason: context.revalidateReason,
		},
		{ method: request.method, url: request.path },
	);
};

/** A check that stops the server from starting (SMTP without TLS, a missing constraint). */
export async function reportStartupError(error: unknown) {
	captureError(error, { kind: "startup" });
	await flushMonitoring();
}
