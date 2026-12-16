import { buttonClass, EmptyState } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { colleagueLine } from "~/components/pro/messages/colleague-line";
import { FindColleague } from "~/components/pro/messages/find-colleague";
import { FirstMessage } from "~/components/pro/messages/first-message";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShell } from "~/components/pro/pro-shell";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { Link, redirect } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { colleagueLabels } from "~/lib/colleague-labels";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { standaloneLink } from "~/lib/rhythm";
import { requireProAccess } from "~/server/auth/guard";
import { getDb } from "~/server/db";
import { messagingEnabled } from "~/server/messaging/config";
import { standing } from "~/server/messaging/people";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/messagerie/nouveau">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Messaging.findPage" });
	return { title: t("title"), robots: NO_INDEX };
}

async function NewMessage({
	locale,
	searchParams,
}: {
	locale: Locale;
	searchParams: Props["searchParams"];
}) {
	if (!messagingEnabled()) notFound();
	const access = await requireProAccess(locale, ["ready"]);
	// The inbox says what it takes to write to a colleague.
	if (!(await standing(getDb(), access.session.user.id))) {
		redirect({ href: PRO_ROUTES.messages, locale });
	}
	const t = await getTranslations({ locale, namespace: "Messaging.findPage" });
	const shell = { locale, messages: PRO_MESSAGES.messages, current: PRO_ROUTES.messages };
	const labels = await colleagueLabels(locale);
	const back = (
		<p>
			<Link href={PRO_ROUTES.messages} className={`link ${standaloneLink}`}>
				{t("back")}
			</Link>
		</p>
	);
	const slug = (await searchParams).a;
	if (typeof slug !== "string" || slug === "") {
		return (
			<ProShell {...shell} title={t("title")} lead={t("lead")}>
				<FindColleague labels={labels} />
				{back}
			</ProShell>
		);
	}
	const colleague = await caller.messaging.colleague({ slug }).catch(() => null);
	if (!colleague) {
		return (
			<ProShell {...shell} title={t("title")}>
				<EmptyState
					title={t("unavailable.title")}
					description={t("unavailable.body")}
					action={
						<Link href={PRO_ROUTES.messagesNew} className={buttonClass("ink")}>
							{t("unavailable.action")}
						</Link>
					}
				/>
				{back}
			</ProShell>
		);
	}
	if (colleague.conversationId) {
		redirect({
			href: { pathname: "/pro/messagerie/[id]", params: { id: colleague.conversationId } },
			locale,
		});
	}
	return (
		<ProShell
			{...shell}
			title={t("firstTitle", { name: colleague.name })}
			lead={colleagueLine(labels, colleague)}
		>
			<FirstMessage slug={colleague.slug} name={colleague.name} />
			{back}
		</ProShell>
	);
}

export default async function NewMessagePage({ params, searchParams }: Props) {
	const locale = resolveLocale((await params).locale);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<NewMessage locale={locale} searchParams={searchParams} />
		</Suspense>
	);
}
