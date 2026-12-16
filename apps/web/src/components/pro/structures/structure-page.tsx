import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";
import { structureAgendasEnabled } from "~/server/structures/agendas/config";

const TABS = {
	page: "/pro/structures/[id]",
	schedule: "/pro/structures/[id]/horaires",
	professionals: "/pro/structures/[id]/professionnels",
	team: "/pro/structures/[id]/equipe",
	agenda: "/pro/structures/[id]/agenda",
	agendas: "/pro/structures/[id]/agendas",
} as const;

type Tab = keyof typeof TABS;

/** The owner alone decides who works there, who manages the page and whose agendas it runs. */
const OWNER_TABS: readonly Tab[] = ["professionals", "team", "agendas"];
/** A secretary handles the agendas, not what the page states. */
const EDITOR_TABS: readonly Tab[] = ["page", "schedule"];
/** Only where a structure may run agendas (FEATURE_BOOKING too). */
const AGENDA_TABS: readonly Tab[] = ["agenda", "agendas"];

type Structure = Awaited<ReturnType<typeof getProContext>>["structures"][number];

/**
 * A page about one structure of the signed-in person (`id`, its organization), under its name
 * and the links between its pages. Anyone else's structure is a page that does not exist.
 */
export async function StructurePage({
	locale,
	id,
	tab,
	lead,
	messages,
	children,
}: {
	locale: Locale;
	id: string;
	tab: Tab;
	lead: string;
	messages: readonly string[];
	children: (structure: Structure, userId: string) => ReactNode | Promise<ReactNode>;
}) {
	const access = await requireProAccess(locale, ["ready"]);
	const userId = access.session.user.id;
	const structure = (await getProContext(userId)).structures.find(
		(item) => item.organizationId === id,
	);
	const agendas = structureAgendasEnabled();
	const tabs = (Object.keys(TABS) as Tab[]).filter(
		(key) =>
			(structure?.isOwner || !OWNER_TABS.includes(key)) &&
			(structure?.canEdit || !EDITOR_TABS.includes(key)) &&
			(agendas || !AGENDA_TABS.includes(key)),
	);
	if (!structure || !tabs.includes(tab)) notFound();
	const t = await getTranslations({ locale, namespace: "Structures" });
	const tAgendas = await getTranslations({ locale, namespace: "StructureAgendas.tabs" });
	return (
		<ProShell
			locale={locale}
			messages={messages}
			current={PRO_ROUTES.structures}
			title={structure.name}
			lead={lead}
		>
			<div className="flex flex-col gap-4">
				<nav aria-label={t("tabs.label", { name: structure.name })}>
					<ul className="flex flex-wrap gap-3">
						{tabs.map((key) => (
							<li key={key}>
								<Link
									href={{ pathname: TABS[key], params: { id } }}
									aria-current={key === tab ? "page" : undefined}
									className="inline-flex min-h-11 items-center rounded-field border border-rule-soft px-4 py-2 text-ink no-underline hover:border-ink aria-[current]:border-2 aria-[current]:border-ink aria-[current]:font-semibold"
								>
									{key === "agenda" || key === "agendas" ? tAgendas(key) : t(`tabs.${key}`)}
								</Link>
							</li>
						))}
					</ul>
				</nav>
				<p>
					<Link
						href={{ pathname: "/etablissement/[slug]", params: { slug: structure.slug } }}
						className="link inline-flex min-h-11 items-center text-body"
					>
						{t("viewPublic")}
					</Link>
				</p>
			</div>
			{await children(structure, userId)}
		</ProShell>
	);
}
