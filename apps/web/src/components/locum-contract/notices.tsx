import { DENTIST_MODEL_URL } from "@apercura/core/locum/contract";
import { Notice } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { standaloneLink } from "~/lib/rhythm";

/** What the contract is and is not, said before anyone fills it in or signs it. */
export async function ContractNotice({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "LocumContract.notice" });
	return (
		<Notice role="none" title={t("title")}>
			<p>{t("body")}</p>
			<p className="mt-2">{t("french")}</p>
		</Notice>
	);
}

/** Dentists have no contract of ours: the code makes their Ordre's own model compulsory. */
export async function DentistContract({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "LocumContract.dentists" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	return (
		<div className="flex max-w-[65ch] flex-col gap-3">
			<h2 className="type-title text-ink">{t("title")}</h2>
			<p className="text-body text-ink">{t("body")}</p>
			<p>
				<a
					href={DENTIST_MODEL_URL}
					rel="noopener noreferrer"
					className={`link ${standaloneLink} text-body`}
				>
					{t("link")}
					<span className="sr-only"> ({tSite("externalLink")})</span>
				</a>
			</p>
		</div>
	);
}
