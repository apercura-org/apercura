import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AnnouncementsEditor } from "~/components/pro/announcements/announcements-editor";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { ScheduleEditor } from "~/components/pro/schedule/schedule-editor";
import { MARKET_LOCALES, practitionerPageLocale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import {
	ANNOUNCEMENTS_COUNTRY,
	announcementsOffered,
	announcementsShown,
} from "~/server/announcements/config";
import { ANNOUNCEMENT_TEMPLATES } from "~/server/announcements/templates";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/horaires">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "ScheduleEditor" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Schedule({ locale }: { locale: Locale }) {
	const access = await requireProAccess(locale, ["ready"]);
	const t = await getTranslations({ locale, namespace: "ScheduleEditor" });
	const tEditor = await getTranslations({ locale, namespace: "Editor" });
	// The pages the person may edit: an assistant has none here.
	const page = (await getProContext(access.session.user.id)).pages[0];
	const data = page ? await caller.schedule.get({ organizationId: page.organizationId }) : null;
	// Information for patients (FEATURE_ANNOUNCEMENTS): pages of France, in France's space.
	const announcements =
		page && data && announcementsOffered(locale) && announcementsShown(page.country)
			? await caller.announcements.get({ organizationId: page.organizationId })
			: null;
	// The templates in the language of the page they are printed on, whatever the space's.
	const tTemplates = announcements
		? await getTranslations({
				locale: MARKET_LOCALES[ANNOUNCEMENTS_COUNTRY],
				namespace: "Announcements.templates",
			})
		: null;
	const templates = tTemplates
		? ANNOUNCEMENT_TEMPLATES.map((template) => ({
				...template,
				label: tTemplates(`${template.id}.label`),
				title: tTemplates(`${template.id}.title`),
				body: tTemplates(`${template.id}.body`),
			}))
		: [];
	return (
		<ProShell
			locale={locale}
			messages={PRO_MESSAGES.schedule}
			current={PRO_ROUTES.schedule}
			title={t("title")}
			lead={data ? t("lead") : undefined}
		>
			{page && data ? (
				<div className="flex max-w-[52rem] flex-col gap-10">
					<p className="text-body">
						<Link
							href={{ pathname: "/praticien/[slug]", params: { slug: page.slug } }}
							locale={practitionerPageLocale(page.country, locale)}
							className="link"
						>
							{tEditor("viewPublic")}
						</Link>
					</p>
					<ScheduleEditor organizationId={page.organizationId} data={data} />
					{announcements ? (
						<AnnouncementsEditor
							organizationId={page.organizationId}
							data={announcements}
							templates={templates}
						/>
					) : null}
				</div>
			) : (
				<EmptyState
					title={tEditor("empty.title")}
					description={tEditor("empty.body")}
					action={
						<Link href={PRO_ROUTES.claimStart} className={buttonClass("ink")}>
							{tEditor("empty.action")}
						</Link>
					}
				/>
			)}
		</ProShell>
	);
}

export default async function SchedulePage({ params }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Schedule locale={locale} />
		</Suspense>
	);
}
