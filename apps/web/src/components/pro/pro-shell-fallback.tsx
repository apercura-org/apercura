import { SkeletonText } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/routing";
import { rhythm } from "~/lib/rhythm";

/** Printed while the session is read: the page frame's column, with placeholder lines. */
export async function ProShellFallback({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "auth.common" });
	return (
		<div className={`${rhythm.column} ${rhythm.page} flex-1`}>
			<SkeletonText lines={4} label={t("loading")} />
		</div>
	);
}
