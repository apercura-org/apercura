import { ClientIsland, GDPR_MESSAGES } from "~/components/client-island";
import { RemovalForm, ReportForm } from "~/components/gdpr-forms";
import type { Locale } from "~/i18n/routing";
import { TRPCReactProvider } from "~/trpc/client";

export type LegalFormProps = { form: "report" | "removal"; locale: Locale };

/**
 * The report and removal forms of the data pages, as their client islands. Only the data route
 * imports this module and hands it to the renderer (`LegalPage`'s `Form`): a module imported by
 * a route ships its client components with it, and the other institutional pages need no form
 * (nor their runtime: Astryx's controls, tRPC and React Query, about 215 KB of JavaScript).
 */
export function LegalForm({ form, locale }: LegalFormProps) {
	return (
		<ClientIsland locale={locale} namespaces={GDPR_MESSAGES}>
			<TRPCReactProvider>{form === "report" ? <ReportForm /> : <RemovalForm />}</TRPCReactProvider>
		</ClientIsland>
	);
}
