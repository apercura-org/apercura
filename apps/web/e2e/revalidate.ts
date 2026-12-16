import { revalidationBody, signRevalidation } from "@apercura/core/revalidation";
import { type APIRequestContext, expect } from "@playwright/test";
import { E2E_BOOKING_ENV } from "./booking-env";

/** Has the server of `request` render the pages of these tags again, as an import does. */
export async function revalidate(request: APIRequestContext, tags: string[]) {
	const body = revalidationBody(tags);
	const timestamp = Math.floor(Date.now() / 1000);
	const response = await request.post("/api/revalidate", {
		data: body,
		headers: {
			"content-type": "application/json",
			"x-apercura-timestamp": String(timestamp),
			"x-apercura-signature": signRevalidation(E2E_BOOKING_ENV.REVALIDATE_SECRET, timestamp, body),
		},
	});
	expect(response.ok()).toBe(true);
}
