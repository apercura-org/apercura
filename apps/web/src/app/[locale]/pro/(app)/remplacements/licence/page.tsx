import { LOCUM_PROFESSIONS, type LocumRule, REGISTERED_ONLY_RULES } from "@apercura/core/locum";
import { FR_PROFESSIONS } from "@apercura/core/taxonomy";
import { buttonClass, FieldList, FieldRow, Notice } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PageSection } from "~/components/page-frame";
import { LicenceForm } from "~/components/pro/locum/licence-form";
import { LicenceWithdraw } from "~/components/pro/locum/licence-withdraw";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels, studentListings } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getDb } from "~/server/db";
import { todayInParis } from "~/server/locum/clock";
import { locumEnabled } from "~/server/locum/config";
import { councils, type LicenceFacts } from "~/server/locum/licences";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/remplacements/licence">;

/** Printed first among the specialties: most students replace in general practice. */
const GENERAL_PRACTICE = "medecin-generaliste";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Locum.licence" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

/** What the form offers, resolved here: its client part gets words only, never the taxonomy. */
async function formOptions(locale: Locale) {
	const labels = await locumLabels(locale);
	const tRules = await getTranslations({ locale, namespace: "LocumRules" });
	const option = (slug: string) => ({ value: slug, label: labels[slug] ?? slug });
	const listings = studentListings();
	const compare = new Intl.Collator(locale).compare;
	const doctors = listings["10"]
		.map(option)
		.sort(
			(a, b) =>
				Number(b.value === GENERAL_PRACTICE) - Number(a.value === GENERAL_PRACTICE) ||
				compare(a.label, b.label),
		);
	const rule = ({ key, articles }: LocumRule) => ({
		text: tRules(`rules.${key as "nurseRegisteredOnly"}`),
		source: tRules("sources.code", { articles: articles.join(", ") }),
	});
	return {
		professions: LOCUM_PROFESSIONS.map((code) => ({
			value: code,
			label: labels[FR_PROFESSIONS[code]?.slug ?? ""] ?? code,
		})),
		listings: {
			"10": doctors,
			"40": listings["40"].map(option),
			"50": listings["50"].map(option),
		},
		councils: (await councils(getDb())).map(({ code, name }) => ({
			value: code,
			label: `${name} (${code})`,
		})),
		registeredOnly: {
			"60": rule(REGISTERED_ONLY_RULES["60"]),
			"70": rule(REGISTERED_ONLY_RULES["70"]),
		},
	};
}

async function Licence({ locale }: { locale: Locale }) {
	if (!locumEnabled()) notFound();
	await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "Locum.licence" });
	const format = await getFormatter({ locale });
	const labels = await locumLabels(locale);
	const { enabled, approved, pending, ended } = await caller.locum.licence.mine();
	const { standing } = await caller.locum.profile.get();
	const pageHeld = standing !== null && standing.licence === null;
	const day = (iso: string) => {
		const date = parseIsoDate(iso);
		return date ? format.dateTime(noonOf(date), { timeZone: "UTC", dateStyle: "long" }) : iso;
	};
	const facts = (licence: LicenceFacts) => (
		<FieldList>
			<FieldRow
				label={t("facts.name")}
				value={`${licence.firstName} ${licence.lastName}`}
				emptyLabel=""
			/>
			<FieldRow
				label={t("facts.occupation")}
				value={labels[licence.listingSlug] ?? licence.listingSlug}
				emptyLabel=""
			/>
			<FieldRow label={t("facts.council")} value={licence.council} emptyLabel="" />
			<FieldRow label={t("facts.expiresOn")} value={day(licence.expiresOn)} emptyLabel="" />
			<FieldRow
				label={t("facts.rpps")}
				value={licence.rpps ? <span className="tabular">{licence.rpps}</span> : null}
				emptyLabel={t("facts.notGiven")}
			/>
		</FieldList>
	);

	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.locum}
			current={PRO_ROUTES.locum}
			title={t("title")}
			lead={t("lead")}
		>
			{pageHeld ? (
				<Notice role="none" title={t("pageHeld.title")}>
					<p>{t("pageHeld.body")}</p>
					<p>
						<Link href={PRO_ROUTES.locum} className="link">
							{t("pageHeld.action")}
						</Link>
					</p>
				</Notice>
			) : null}

			{approved ? (
				<PageSection
					id="licence-approved"
					title={t("approved.heading")}
					intro={t("approved.body", { date: day(approved.expiresOn) })}
				>
					{facts(approved)}
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("approved.seen")}</p>
					{pageHeld ? null : (
						<div>
							<Link href={PRO_ROUTES.locum} className={buttonClass("stamp")}>
								{t("approved.action")}
							</Link>
						</div>
					)}
				</PageSection>
			) : null}

			{pending ? (
				<PageSection id="licence-pending" title={t("pending.heading")}>
					<Notice title={t("pending.title")}>
						<p>
							{t("pending.body", {
								date: format.dateTime(pending.createdAt, {
									timeZone: "Europe/Paris",
									dateStyle: "long",
								}),
							})}
						</p>
						{approved ? <p>{t("pending.renewal", { date: day(approved.expiresOn) })}</p> : null}
					</Notice>
					{facts(pending)}
					<LicenceWithdraw />
				</PageSection>
			) : null}

			{ended && !pending ? (
				<Notice
					role="none"
					tone={ended.status === "expired" ? "info" : "error"}
					title={t(`ended.${ended.status as "refused"}.title`)}
				>
					<p>{t(`ended.${ended.status as "refused"}.body`, { date: day(ended.expiresOn) })}</p>
					{ended.reason ? <p>{t("ended.reason", { reason: ended.reason })}</p> : null}
				</Notice>
			) : null}

			{pending || pageHeld ? null : (
				<PageSection
					id="licence-form"
					title={approved ? t("form.renewHeading") : t("form.heading")}
					intro={enabled ? t(approved ? "form.renewIntro" : "form.intro") : undefined}
				>
					{enabled ? (
						<LicenceForm
							{...(await formOptions(locale))}
							today={todayInParis(Date.now())}
							initial={approved ?? ended}
						/>
					) : (
						<Notice role="none" title={t("disabled.title")}>
							{t("disabled.body")}
						</Notice>
					)}
				</PageSection>
			)}

			<PageSection id="licence-handling" title={t("handling.heading")}>
				<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-5 text-body text-ink">
					<li>{t("handling.review")}</li>
					<li>{t("handling.document")}</li>
					<li>{t("handling.practices")}</li>
				</ul>
			</PageSection>
		</ProShell>
	);
}

export default async function LicencePage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Licence locale={locale} />
		</Suspense>
	);
}
