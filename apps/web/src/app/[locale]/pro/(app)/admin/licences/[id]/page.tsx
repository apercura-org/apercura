import { Badge, FieldList, FieldRow, Notice } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { LicenceDecision, LicenceRevocation } from "~/components/pro/admin-licence-actions";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { locumLabels } from "~/lib/locum-labels";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requirePlatformAdminPage } from "~/server/auth/admin-guard";
import { locumEnabled } from "~/server/locum/config";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/admin/licences/[id]">;

const sectionHeading = "type-title text-ink";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Admin" });
	return { title: t("licence.metaTitle"), robots: NO_INDEX };
}

async function Detail({ locale, id }: { locale: Locale; id: string }) {
	if (!locumEnabled()) notFound();
	await requirePlatformAdminPage(locale);
	if (!z.uuid().safeParse(id).success) notFound();
	const t = await getTranslations({ locale, namespace: "Admin.licence" });
	const format = await getFormatter({ locale });
	const labels = await locumLabels(locale);
	const licence = await caller.admin.licences.detail({ id }).catch(() => null);
	if (!licence) notFound();
	const { account, document, check, renews } = licence;
	const name = `${licence.firstName} ${licence.lastName}`;
	const day = (iso: string) => {
		const date = parseIsoDate(iso);
		return date ? format.dateTime(noonOf(date), { timeZone: "UTC", dateStyle: "long" }) : iso;
	};
	const moment = (at: Date | null) =>
		at ? format.dateTime(at, { dateStyle: "medium", timeStyle: "short" }) : null;
	const empty = t("fields.empty");
	/** Nothing to decide when it is one's own, or when it could not let them replace anyway. */
	const blocked = licence.own
		? t("own")
		: account.frozen
			? t("frozen")
			: licence.expiresOn < licence.today
				? t("over")
				: null;

	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.adminLicence}
			current={PRO_ROUTES.adminLicences}
			title={t("title", { name })}
		>
			<p>
				<Link href={PRO_ROUTES.adminLicences} className="link">
					{t("back")}
				</Link>
			</p>

			<section aria-labelledby="admin-licence-typed" className="flex flex-col gap-4">
				<h2 id="admin-licence-typed" className={sectionHeading}>
					{t("typed")}
				</h2>
				<FieldList>
					<FieldRow
						label={t("fields.status")}
						value={
							<Badge tone={licence.status === "approved" ? "stamp" : "ink"}>
								{t(`status.${licence.status}`)}
							</Badge>
						}
						emptyLabel={empty}
					/>
					<FieldRow label={t("fields.firstName")} value={licence.firstName} emptyLabel={empty} />
					<FieldRow label={t("fields.lastName")} value={licence.lastName} emptyLabel={empty} />
					<FieldRow
						label={t("fields.occupation")}
						value={labels[licence.listingSlug] ?? licence.listingSlug}
						emptyLabel={empty}
					/>
					<FieldRow label={t("fields.council")} value={licence.council} emptyLabel={empty} />
					<FieldRow
						label={t("fields.expiresOn")}
						value={day(licence.expiresOn)}
						emptyLabel={empty}
					/>
					<FieldRow
						label={t("fields.rpps")}
						value={licence.rpps ? <span className="tabular">{licence.rpps}</span> : null}
						emptyLabel={empty}
					/>
					<FieldRow label={t("fields.sent")} value={moment(licence.createdAt)} emptyLabel={empty} />
					<FieldRow
						label={t("fields.account")}
						value={<span className="break-all">{account.email}</span>}
						emptyLabel={empty}
					/>
					<FieldRow
						label={t("fields.accountCreated")}
						value={moment(account.createdAt)}
						emptyLabel={empty}
					/>
					{check ? (
						<FieldRow
							label={t("fields.check")}
							value={t("checked", {
								channel: t(`channels.${check.channel}`),
								date: day(check.confirmedOn),
							})}
							emptyLabel={empty}
						/>
					) : null}
					{licence.reason ? (
						<FieldRow label={t("fields.reason")} value={licence.reason} emptyLabel={empty} />
					) : null}
				</FieldList>
				{renews ? <p className="text-body text-ink">{t("renews", { date: day(renews) })}</p> : null}
			</section>

			<section aria-labelledby="admin-licence-document" className="flex flex-col gap-4">
				<h2 id="admin-licence-document" className={sectionHeading}>
					{t("document")}
				</h2>
				{document.purged ? (
					<p className="text-body text-ink-muted">{t("purged")}</p>
				) : (
					<p>
						<a
							href={`/api/admin/licence-documents/${licence.id}`}
							target="_blank"
							rel="noopener noreferrer"
							className="link inline-flex min-h-11 items-center font-semibold"
						>
							{t("openDocument")}
							<span className="sr-only"> ({t("newTab")})</span>
						</a>
						<span className="block text-meta text-ink-muted tabular">{document.contentType}</span>
					</p>
				)}
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("auditNote")}</p>
			</section>

			{licence.status === "pending" ? (
				<section aria-labelledby="admin-licence-decision" className="grid gap-6 md:grid-cols-12">
					<div className="flex flex-col gap-2 md:col-span-5">
						<h2 id="admin-licence-decision" className={sectionHeading}>
							{t("decisionTitle")}
						</h2>
						<p className="max-w-[60ch] text-body text-ink">{t("decisionLead")}</p>
					</div>
					<div className="flex flex-col gap-4 md:col-span-7">
						{blocked ? <Notice role="none">{blocked}</Notice> : null}
						{licence.own ? null : (
							<LicenceDecision id={licence.id} today={licence.today} approvable={!blocked} />
						)}
					</div>
				</section>
			) : null}

			{licence.status === "approved" ? (
				<section aria-labelledby="admin-licence-revoke" className="grid gap-6 md:grid-cols-12">
					<div className="flex flex-col gap-2 md:col-span-5">
						<h2 id="admin-licence-revoke" className={sectionHeading}>
							{t("revokeTitle")}
						</h2>
						<p className="max-w-[60ch] text-body text-ink">{t("revokeLead")}</p>
					</div>
					<div className="md:col-span-7">
						{licence.own ? (
							<Notice role="none">{t("own")}</Notice>
						) : (
							<LicenceRevocation id={licence.id} />
						)}
					</div>
				</section>
			) : null}
		</ProShell>
	);
}

export default async function AdminLicencePage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Detail locale={locale} id={id} />
		</Suspense>
	);
}
