import { connection } from "next/server";
import { toLocale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { siteOrigin } from "~/lib/site-url";
import { getSessionFor } from "~/server/auth/session";
import {
	ACCOUNT_PROVIDERS,
	type AccountProvider,
	accountClient,
} from "~/server/booking/calendar-sync/accounts/config";
import {
	type AccountReturn,
	finishAccountLink,
} from "~/server/booking/calendar-sync/accounts/connect";
import { bookingRuntime } from "~/trpc/booking-runtime";
import { createTRPCContext } from "~/trpc/context";

/**
 * Where Google and Microsoft send a practitioner back after they gave, or refused, the access to
 * their calendar (docs/calendar-accounts.md). Whatever happened, the answer is the booking
 * settings with one word about it: the code, the state and the provider's own message stop here.
 */
export async function GET(
	request: Request,
	context: RouteContext<"/api/pro/calendar-account/[provider]">,
) {
	// Per-request: never prerendered at build time.
	await connection();
	const { provider } = await context.params;
	if (!isProvider(provider) || !accountClient(provider)) {
		return Response.json({ error: "NOT_FOUND" }, { status: 404 });
	}
	const params = new URL(request.url).searchParams;
	// Signed out meanwhile, or not proved by a second factor: the page asks, then they start again.
	const current = await getSessionFor(request.headers);
	if (!current?.session.mfaVerifiedAt) {
		return toSettings({ outcome: "expired", calendarId: null, locale: null });
	}
	const runtime = bookingRuntime(await createTRPCContext({ headers: request.headers }));
	return toSettings(
		await finishAccountLink(
			runtime,
			{ sessionId: current.session.id, userId: current.user.id },
			provider,
			{ state: params.get("state"), code: params.get("code"), error: params.get("error") },
		),
	);
}

const isProvider = (value: string): value is AccountProvider =>
	(ACCOUNT_PROVIDERS as readonly string[]).includes(value);

function toSettings({ outcome, calendarId, locale }: AccountReturn): Response {
	const query = new URLSearchParams({
		account: outcome,
		...(calendarId ? { calendar: calendarId } : {}),
	});
	const path = localePath(locale ?? toLocale(null), PRO_ROUTES.agendaSettings);
	return new Response(null, {
		status: 303,
		headers: {
			Location: `${siteOrigin()}${path}?${query}#settings-sync`,
			"Cache-Control": "private, no-store",
			// The address of this request holds the code.
			"Referrer-Policy": "no-referrer",
			"X-Robots-Tag": "noindex, nofollow",
		},
	});
}
