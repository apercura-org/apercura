"use client";

import { useLocale, useTranslations } from "next-intl";
import { practitionerPageLocale, toLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { StudentNote } from "~/server/locum/eligibility";
import { useCivilDate } from "./locum-shared";

/** A locum's name, which opens their public page when they have one: a student has none. */
export function LocumName({ name, slug }: { name: string; slug: string | null }) {
	const locale = toLocale(useLocale());
	return slug ? (
		<Link
			href={{ pathname: "/praticien/[slug]", params: { slug } }}
			locale={practitionerPageLocale("FR", locale)}
			className="link w-fit"
		>
			{name}
		</Link>
	) : (
		<span>{name}</span>
	);
}

/** Read next to a student's name, always: until when they may replace, and who says so. */
export function StudentLine({ student }: { student: StudentNote | null }) {
	const t = useTranslations("Locum.student");
	const { shortDay } = useCivilDate();
	if (!student) return null;
	const values = { date: shortDay(student.until), council: student.council };
	return (
		<p className="max-w-[65ch] text-meta text-ink">
			{t(student.ended ? "ended" : "valid", values)}
		</p>
	);
}
