import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ProShell } from "~/components/pro/pro-shell";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { requireProAccess } from "~/server/auth/guard";
import { getProContext } from "~/server/pro-context";

const TABS = {
	page: "/pro/structures/[id]",
	schedule: "/pro/structures/[id]/horaires",
	professionals: "/pro/structures/[id]/professionnels",
	team: "/pro/structures/[id]/equipe",
} as const;

/** The owner alone decides who works there and who manages the page. */
const OWNER_TABS = ["professionals", "team"];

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
	tab: keyof typeof TABS;
	lead: string;
	messages: readonly string[];
	children: (structure: Structure, userId: string) => ReactNode | Promise<ReactNode>;
}) {
	const access = await requireProAccess(locale, ["ready"]);
	const userId = access.session.user.id;
	const structure = (await getProContext(userId)).structures.find(
		(item) => item.organizationId === id,
	);
	const tabs = (Object.keys(TABS) as (keyof typeof TABS)[]).filter(
		(key) => structure?.isOwner || !OWNER_TABS.includes(key),
	);
	if (!structure || !tabs.includes(tab)) notFound();
	const t = await getTranslations({ locale, namespace: "Structures" });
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
									{t(`tabs.${key}`)}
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
