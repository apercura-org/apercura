import "server-only";
import type { OpeningKind } from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import { OPENING_LIMITS } from "./config";
import { offered } from "./openings";

/**
 * The openings whose practice asked for people without an account to read them, the latest
 * published first. The name, the page and the address are selected for a succession whose practice
 * turned them on, and for nothing else: members read whose the other openings are, the public does
 * not. `within` narrows them to an area, a condition on `s`, the opening's place.
 */
export async function publicOpenings(db: Database, nowMs: number, within: SQL = sql`true`) {
	const rows = await db.execute<{
		id: string;
		kind: OpeningKind;
		listing_slug: string;
		town: string | null;
		department_code: string | null;
		department: string | null;
		available_from: string | null;
		available_month: boolean;
		days_per_week: string | null;
		description: string | null;
		software: string | null;
		secretariat: boolean | null;
		home_visits: boolean | null;
		monthly_fee_cents: number | null;
		fee_percent: string | null;
		practitioner: { name: string; slug: string; address: string | null } | null;
	}>(sql`
		select m.id, m.kind, m.listing_slug, coalesce(pl.name, s.commune_label) as town,
			d.code as department_code, d.name as department, m.available_from::text,
			m.available_month, m.days_per_week::text, m.description, m.software, m.secretariat,
			m.home_visits, m.monthly_fee_cents, m.fee_percent::text,
			case when m.kind = 'succession' and m.show_name then json_build_object(
				'name', p.first_name || ' ' || p.last_name, 'slug', p.slug,
				'address', coalesce(s.geo_address_line, s.address_line)
			) end as practitioner
		from locum.openings m
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		left join directory.places d on d.country = p.country and d.kind = 'department'
			and d.code = pl.department_code
		where m.is_public and ${offered(nowMs)} and ${within}
		order by m.published_at desc, m.id desc
		limit ${OPENING_LIMITS.publicPage}
	`);
	return rows.map((row) => ({
		id: row.id,
		kind: row.kind,
		listingSlug: row.listing_slug,
		town: row.town,
		department:
			row.department_code && row.department
				? { code: row.department_code, name: row.department }
				: null,
		available: row.available_from ? { from: row.available_from, month: row.available_month } : null,
		daysPerWeek: row.days_per_week === null ? null : Number(row.days_per_week),
		description: row.description,
		software: row.software,
		secretariat: row.secretariat,
		homeVisits: row.home_visits,
		monthlyFeeCents: row.monthly_fee_cents,
		feePercent: row.fee_percent === null ? null : Number(row.fee_percent),
		practitioner: row.practitioner,
	}));
}

export type PublicOpening = Awaited<ReturnType<typeof publicOpenings>>[number];
