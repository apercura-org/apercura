"use client";

import {
	Badge,
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Notice,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "~/i18n/navigation";
import { authClient } from "~/lib/auth-client";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { SecuritySection, useAction } from "./security-section";

/** The account's open sessions, each revocable, and signing out everywhere. */
export function SessionsSection() {
	const t = useTranslations("auth");
	const format = useFormatter();
	const router = useRouter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const sessions = useQuery(trpc.account.sessions.queryOptions());
	const revoke = useMutation(
		trpc.account.revokeSession.mutationOptions({
			onSuccess: () =>
				queryClient.invalidateQueries({ queryKey: trpc.account.sessions.queryKey() }),
		}),
	);
	const everywhere = useAction();

	return (
		<SecuritySection
			id="security-sessions"
			title={t("security.sessions.heading")}
			lead={t("security.sessions.lead")}
		>
			{revoke.isError || sessions.isError ? (
				<Notice tone="error" title={t("errors.generic")} />
			) : null}
			{everywhere.error ? <Notice tone="error" title={t(`errors.${everywhere.error}`)} /> : null}
			{sessions.data ? (
				<DataTable aria-labelledby="security-sessions">
					<DataTableHeader>
						<DataTableHeaderCell>{t("security.sessions.device")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("security.sessions.lastActive")}</DataTableHeaderCell>
						<DataTableHeaderCell>
							<span className="sr-only">{t("security.actions")}</span>
						</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{sessions.data.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell className="max-w-[24ch] break-words text-meta">
									{item.userAgent || t("security.sessions.unknownDevice")}
								</DataTableCell>
								<DataTableCell className="tabular text-meta">
									{format.dateTime(item.updatedAt, { dateStyle: "medium", timeStyle: "short" })}
								</DataTableCell>
								<DataTableCell align="end">
									{item.current ? (
										<Badge>{t("security.sessions.current")}</Badge>
									) : (
										<Button
											intent="quiet"
											isDisabled={revoke.isPending}
											onPress={() => revoke.mutate({ id: item.id })}
										>
											{t("security.sessions.revoke")}
										</Button>
									)}
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			) : (
				<p className="text-body text-ink-muted" role="status">
					{t("common.loading")}
				</p>
			)}
			<div className="flex flex-col gap-2">
				<p className="text-meta text-ink-muted">{t("security.sessions.everywhereHint")}</p>
				<div>
					<Button
						intent="ink"
						isPending={everywhere.pending}
						pendingLabel={t("common.pending")}
						onPress={() =>
							void everywhere.run(async () => {
								const result = await authClient.revokeSessions();
								if (!result.error) {
									router.replace(PRO_ROUTES.signIn);
									router.refresh();
								}
								return result;
							})
						}
					>
						{t("security.sessions.everywhere")}
					</Button>
				</div>
			</div>
		</SecuritySection>
	);
}
