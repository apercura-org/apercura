import type { Database } from "@apercura/db";
import { member, user } from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { type Locale, toLocale } from "~/i18n/locales";

/** Language of the practice's owner: the one of what is written to their own calendar. */
export async function ownerLocale(db: Database, organizationId: string): Promise<Locale> {
	const [owner] = await db
		.select({ locale: user.locale })
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.where(and(eq(member.organizationId, organizationId), eq(member.role, "owner")))
		.limit(1);
	return toLocale(owner?.locale);
}
