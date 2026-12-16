import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import type { Locale } from "~/i18n/routing";
import { TRPCReactProvider } from "~/trpc/client";
import { ClientIsland } from "../client-island";

/** A public form of this feature, or the sentence that replaces it without JavaScript. */
export async function FormIsland({
	locale,
	namespaces,
	children,
}: {
	locale: Locale;
	namespaces: readonly string[];
	children: ReactNode;
}) {
	const t = await getTranslations({ locale, namespace: "ProApi" });
	return (
		<>
			{/* /theme.js marks the document `data-js`: the proof of work needs a script. */}
			<p className="max-w-[65ch] text-body text-ink [html[data-js]_&]:hidden">{t("noScript")}</p>
			<div className="hidden [html[data-js]_&]:block">
				<ClientIsland
					locale={locale}
					namespaces={["ProApi.errors", "booking.panel.altcha", ...namespaces]}
				>
					<TRPCReactProvider>{children}</TRPCReactProvider>
				</ClientIsland>
			</div>
		</>
	);
}
