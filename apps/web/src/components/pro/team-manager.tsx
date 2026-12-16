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
	Dialog,
	Form,
	ListBoxItem,
	Notice,
	Select,
	SkeletonText,
	TextField,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "./agenda/agenda-shared";
import { TemporaryAccesses } from "./locum/handover/temporary-accesses";
import { TeamInvitations } from "./team/team-invitations";
import {
	ROLES,
	type Role,
	rolesOf,
	type TeamKind,
	type TeamResult,
	TeamRoles,
	useRoleName,
} from "./team/team-roles";

const sectionHeading = "type-title text-ink";

/**
 * The owner's team page: what each role can do, the invitation form, the members (with whether
 * they set up a second factor) and the open invitations. Every change is checked again on the
 * server against the membership read from the database.
 */
export function TeamManager({
	organizationId,
	userId,
	kind = "practice",
	agendas = false,
	replacements,
}: {
	organizationId: string;
	userId: string;
	kind?: TeamKind;
	/** The establishment may run agendas: its team has secretaries. */
	agendas?: boolean;
	/** The practice offers replacements: the roles say who may commit it. */
	replacements: boolean;
}) {
	const t = useTranslations("Team");
	const roleName = useRoleName(kind);
	const offered = rolesOf(kind, agendas);
	const tCommon = useTranslations("Agenda.common");
	const locale = useLocale();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const team = useQuery(trpc.team.list.queryOptions({ organizationId }));
	const invite = useMutation(trpc.team.invite.mutationOptions());
	const updateRole = useMutation(trpc.team.updateRole.mutationOptions());
	const remove = useMutation(trpc.team.remove.mutationOptions());
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<Role>(kind === "structure" ? "practitioner" : "assistant");
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<TeamResult>(null);
	const [inviteResult, setInviteResult] = useState<TeamResult>(null);
	const [roles, setRoles] = useState<Record<string, Role>>({});
	const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.team.pathKey() });
	const emailInvalid = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

	const send = (address: string, chosen: Role) =>
		invite.mutate(
			{ organizationId, email: address, role: chosen, locale },
			{
				onSuccess: (created) => {
					setInviteResult({ tone: "success", text: t("invite.sent", { email: created.email }) });
					setEmail("");
					setSubmitted(false);
					void refresh();
				},
				onError: (error) =>
					setInviteResult({
						tone: "error",
						text:
							error.message === "ALREADY_MEMBER"
								? t("invite.alreadyMember")
								: error.data?.code === "TOO_MANY_REQUESTS"
									? t("invite.rateLimited")
									: tCommon("failed"),
					}),
			},
		);

	const onInvite = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setInviteResult(null);
		if (emailInvalid) return;
		send(email.trim(), role);
	};

	return (
		<div className="flex flex-col gap-12">
			<TeamRoles kind={kind} agendas={agendas} replacements={replacements} />

			<section aria-labelledby="team-invite" className="flex flex-col gap-4">
				<h2 id="team-invite" className={sectionHeading}>
					{t("invite.heading")}
				</h2>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("invite.note")}</p>
				<Form onSubmit={onInvite} className="flex flex-col gap-4" validationBehavior="aria">
					<div className="grid max-w-3xl gap-4 sm:grid-cols-[2fr_1fr]">
						<TextField
							label={t("invite.email")}
							type="email"
							value={email}
							onChange={setEmail}
							isRequired
							maxLength={254}
							autoComplete="off"
							isInvalid={submitted && emailInvalid}
							errorMessage={t("invite.invalidEmail")}
						/>
						{offered.length > 1 ? (
							<Select
								label={t("invite.role")}
								selectedKey={role}
								onSelectionChange={(key) => key !== null && setRole(key as Role)}
							>
								{offered.map((item) => (
									<ListBoxItem key={item} id={item}>
										{roleName(item)}
									</ListBoxItem>
								))}
							</Select>
						) : null}
					</div>
					<div>
						<Button
							intent="stamp"
							type="submit"
							isPending={invite.isPending}
							pendingLabel={t("invite.pending")}
						>
							{t("invite.submit")}
						</Button>
					</div>
					<ActionStatus result={inviteResult} className="max-w-3xl" />
				</Form>
			</section>

			<section aria-labelledby="team-members" className="flex flex-col gap-4">
				<h2 id="team-members" className={sectionHeading}>
					{t("members.heading")}
				</h2>
				{team.isPending ? (
					<SkeletonText lines={3} label={t("members.heading")} />
				) : team.isError ? (
					<Notice tone="error">{tCommon("loadFailed")}</Notice>
				) : (
					// The owner alone has nothing to press in this table: the keyboard scrolls it all the same.
					<section
						// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable from the keyboard.
						tabIndex={0}
						aria-labelledby="team-members"
						className="overflow-x-auto focus-visible:-outline-offset-3"
					>
						<DataTable aria-labelledby="team-members">
							<DataTableHeader>
								<DataTableHeaderCell>{t("members.columns.name")}</DataTableHeaderCell>
								<DataTableHeaderCell>{t("members.columns.role")}</DataTableHeaderCell>
								<DataTableHeaderCell>{t("members.columns.factor")}</DataTableHeaderCell>
								<DataTableHeaderCell>{t("members.columns.actions")}</DataTableHeaderCell>
							</DataTableHeader>
							<DataTableBody>
								{team.data.members.map((person) => {
									const self = person.userId === userId;
									const current = (ROLES as readonly string[]).includes(person.role)
										? (person.role as Role)
										: "assistant";
									const chosen = roles[person.id] ?? current;
									return (
										<DataTableRow key={person.id}>
											<DataTableCell>
												<span className="flex flex-col">
													<span className="font-semibold">
														{person.name}
														{self ? (
															<span className="ms-2 align-middle">
																<Badge>{t("members.you")}</Badge>
															</span>
														) : null}
													</span>
													<span className="text-meta text-ink-muted">{person.email}</span>
												</span>
											</DataTableCell>
											<DataTableCell>
												{person.owner ? (
													roleName("owner")
												) : offered.length === 1 ? (
													roleName(current)
												) : (
													<Select
														aria-label={t("members.roleOf", { name: person.name })}
														label={
															<span className="sr-only">
																{t("members.roleOf", { name: person.name })}
															</span>
														}
														selectedKey={chosen}
														onSelectionChange={(key) =>
															key !== null &&
															setRoles((all) => ({ ...all, [person.id]: key as Role }))
														}
														className="min-w-40"
													>
														{offered.map((item) => (
															<ListBoxItem key={item} id={item}>
																{roleName(item)}
															</ListBoxItem>
														))}
													</Select>
												)}
											</DataTableCell>
											<DataTableCell>
												{person.secondFactor ? t("members.factorYes") : t("members.factorNo")}
											</DataTableCell>
											<DataTableCell>
												{person.owner || self ? null : (
													<span className="flex flex-wrap gap-x-1">
														{chosen !== current ? (
															<Button
																intent="quiet"
																isPending={
																	updateRole.isPending &&
																	updateRole.variables?.memberId === person.id
																}
																onPress={() =>
																	updateRole.mutate(
																		{ organizationId, memberId: person.id, role: chosen },
																		{
																			onSuccess: () => {
																				setResult({
																					tone: "success",
																					text: t("members.roleChanged"),
																				});
																				void refresh();
																			},
																			onError: () =>
																				setResult({ tone: "error", text: tCommon("failed") }),
																		},
																	)
																}
															>
																{t("members.saveRole")}
															</Button>
														) : null}
														<Button
															intent="quiet"
															aria-label={t("members.removeLabel", { name: person.name })}
															onPress={() => setRemoving({ id: person.id, name: person.name })}
														>
															{t("members.remove")}
														</Button>
													</span>
												)}
											</DataTableCell>
										</DataTableRow>
									);
								})}
							</DataTableBody>
						</DataTable>
					</section>
				)}
			</section>

			<ActionStatus result={result} className="min-h-0 -mt-8" />

			{team.data ? <TemporaryAccesses accesses={team.data.temporary} /> : null}

			{team.data ? (
				<TeamInvitations
					organizationId={organizationId}
					kind={kind}
					invitations={team.data.invitations}
					resending={invite.isPending ? (invite.variables?.email ?? null) : null}
					onResend={send}
					onResult={setResult}
					onChanged={refresh}
				/>
			) : null}

			{removing ? (
				<Dialog
					role="alertdialog"
					title={t("members.removeTitle", { name: removing.name })}
					closeLabel={tCommon("close")}
					isOpen
					onOpenChange={(open) => {
						if (!open) setRemoving(null);
					}}
				>
					{({ close }) => (
						<div className="flex flex-col gap-4">
							<p className="text-body text-ink">
								{t(kind === "structure" ? "structure.removeBody" : "members.removeBody")}
							</p>
							<div className="flex flex-wrap gap-3">
								<Button
									intent="ink"
									isPending={remove.isPending}
									onPress={() =>
										remove.mutate(
											{ organizationId, memberId: removing.id },
											{
												onSuccess: () => {
													setResult({
														tone: "success",
														text: t("members.removed", { name: removing.name }),
													});
													void refresh();
													close();
												},
												onError: () => setResult({ tone: "error", text: tCommon("failed") }),
											},
										)
									}
								>
									{t("members.confirmRemove")}
								</Button>
								<Button intent="ink" onPress={close}>
									{tCommon("keep")}
								</Button>
							</div>
						</div>
					)}
				</Dialog>
			) : null}
		</div>
	);
}
