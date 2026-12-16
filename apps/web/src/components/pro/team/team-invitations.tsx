"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
} from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ROLES, type Role, type TeamKind, type TeamResult, useRoleName } from "./team-roles";

type Invitation = inferRouterOutputs<AppRouter>["team"]["list"]["invitations"][number];

/** The open invitations: their address, role and expiry, each one resent or cancelled. */
export function TeamInvitations({
	organizationId,
	kind,
	invitations,
	resending,
	onResend,
	onResult,
	onChanged,
}: {
	organizationId: string;
	kind: TeamKind;
	invitations: Invitation[];
	/** The address an invitation is being sent to, while it is. */
	resending: string | null;
	onResend: (email: string, role: Role) => void;
	onResult: (result: TeamResult) => void;
	onChanged: () => Promise<unknown>;
}) {
	const t = useTranslations("Team");
	const roleName = useRoleName(kind);
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const cancel = useMutation(trpc.team.cancelInvitation.mutationOptions());
	return (
		<section aria-labelledby="team-invitations" className="flex flex-col gap-4">
			<h2 id="team-invitations" className="type-title text-ink">
				{t("invitations.heading")}
			</h2>
			{invitations.length === 0 ? (
				<p className="text-body text-ink">{t("invitations.empty")}</p>
			) : (
				<div className="overflow-x-auto">
					<DataTable aria-labelledby="team-invitations">
						<DataTableHeader>
							<DataTableHeaderCell>{t("invitations.columns.email")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("invitations.columns.role")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("invitations.columns.expires")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("invitations.columns.actions")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{invitations.map((item) => {
								const itemRole = (ROLES as readonly string[]).includes(item.role ?? "")
									? (item.role as Role)
									: "assistant";
								return (
									<DataTableRow key={item.id}>
										<DataTableCell>{item.email}</DataTableCell>
										<DataTableCell>{roleName(itemRole)}</DataTableCell>
										<DataTableCell className="tabular">
											{item.expired
												? t("invitations.expired")
												: format.dateTime(item.expiresAt, {
														dateStyle: "medium",
														timeStyle: "short",
													})}
										</DataTableCell>
										<DataTableCell>
											<span className="flex flex-wrap gap-x-1">
												<Button
													intent="quiet"
													aria-label={t("invitations.resendLabel", { email: item.email })}
													isPending={resending === item.email}
													onPress={() => onResend(item.email, itemRole)}
												>
													{t("invitations.resend")}
												</Button>
												<Button
													intent="quiet"
													aria-label={t("invitations.cancelLabel", { email: item.email })}
													isPending={cancel.isPending && cancel.variables?.invitationId === item.id}
													onPress={() =>
														cancel.mutate(
															{ organizationId, invitationId: item.id },
															{
																onSuccess: () => {
																	onResult({ tone: "success", text: t("invitations.cancelled") });
																	void onChanged();
																},
																onError: () => onResult({ tone: "error", text: tCommon("failed") }),
															},
														)
													}
												>
													{t("invitations.cancel")}
												</Button>
											</span>
										</DataTableCell>
									</DataTableRow>
								);
							})}
						</DataTableBody>
					</DataTable>
				</div>
			)}
		</section>
	);
}
