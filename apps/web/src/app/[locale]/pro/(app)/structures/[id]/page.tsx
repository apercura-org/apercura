import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PRO_MESSAGES } from "~/components/pro/pro-messages";
import { ProShellFallback } from "~/components/pro/pro-shell-fallback";
import { StructureEditor } from "~/components/pro/structures/structure-editor";
import { StructureOwnership } from "~/components/pro/structures/structure-ownership";
import { StructurePage } from "~/components/pro/structures/structure-page";
import type { Locale } from "~/i18n/routing";
import { NO_INDEX, resolveLocale } from "~/lib/locale";
import { formatPhone } from "~/lib/practitioner-view";
import { caller } from "~/trpc/server";

export const instant = false;

type Props = PageProps<"/[locale]/pro/structures/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = resolveLocale((await params).locale);
	const t = await getTranslations({ locale, namespace: "Structures" });
	return { title: t("metaTitle"), robots: NO_INDEX };
}

async function Page({ locale, id }: { locale: Locale; id: string }) {
	const t = await getTranslations({ locale, namespace: "Structures" });
	return (
		<StructurePage
			locale={locale}
			id={id}
			tab="page"
			lead={t("editor.lead")}
			messages={PRO_MESSAGES.structurePage}
		>
			{async (structure, userId) => {
				const [data, team] = await Promise.all([
					caller.structures.get({ organizationId: id }),
					structure.isOwner ? caller.team.list({ organizationId: id }) : null,
				]);
				return (
					<div className="flex max-w-[52rem] flex-col gap-12">
						<StructureEditor
							organizationId={id}
							data={data}
							registerPhone={data.registerPhone ? formatPhone(data.registerPhone) : null}
						/>
						{team ? (
							<StructureOwnership
								organizationId={id}
								name={structure.name}
								members={team.members
									.filter((person) => person.userId !== userId)
									.map(({ userId: memberId, name, email }) => ({ userId: memberId, name, email }))}
							/>
						) : null}
					</div>
				);
			}}
		</StructurePage>
	);
}

export default async function StructureEditorPage({ params }: Props) {
	const { locale: requested, id } = await params;
	const locale = resolveLocale(requested);
	setRequestLocale(locale);
	return (
		<Suspense fallback={<ProShellFallback locale={locale} />}>
			<Page locale={locale} id={id} />
		</Suspense>
	);
}
