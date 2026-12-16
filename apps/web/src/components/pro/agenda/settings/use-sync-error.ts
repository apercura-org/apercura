import { useTranslations } from "next-intl";
import { errorCode } from "../agenda-shared";

const ERRORS = [
	"SYNC_ADDRESS_REFUSED",
	"SYNC_UNREACHABLE",
	"SYNC_AUTH_FAILED",
	"SYNC_NOT_A_CALENDAR",
	"SYNC_TOO_LARGE",
	"SYNC_RECONNECT",
	"RATE_LIMITED",
] as const;

/** The ones whose usual words speak of an address and a password, which an account has not. */
const OF_ACCOUNT = ["SYNC_UNREACHABLE", "SYNC_AUTH_FAILED", "SYNC_NOT_A_CALENDAR"] as const;

/** What went wrong with the external calendar, in words; `account` is for Google and Microsoft. */
export function useSyncError({ account = false }: { account?: boolean } = {}) {
	const t = useTranslations("Agenda.settings.sync.errors");
	const tAccount = useTranslations("Agenda.settings.syncAccount.errors");
	const tCommon = useTranslations("Agenda.common");
	return (error: unknown) => {
		const raw = errorCode(error);
		// The limit every change shares answers with another code than this feature's own.
		if (raw === "TOO_MANY_REQUESTS") return t("RATE_LIMITED");
		const own = account ? OF_ACCOUNT.find((known) => known === raw) : undefined;
		if (own) return tAccount(own);
		const code = ERRORS.find((known) => known === raw);
		return code ? t(code) : tCommon("failed");
	};
}
