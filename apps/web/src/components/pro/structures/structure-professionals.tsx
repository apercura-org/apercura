"use client";

import { Button, Form, TextField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";

type Professional = {
	id: number;
	status: string;
	since: Date;
	name: string;
	occupation: string | null;
	slug: string;
};
type Result = { tone: "success" | "error"; text: string } | null;

/** The refusals of an invitation that name their reason (`Structures.professionals.errors`). */
const ERRORS = [
	"NOT_FOUND",
	"NOT_CLAIMED",
	"ALREADY_INVITED",
	"ALREADY_LINKED",
	"DECLINED",
	"TOO_MANY",
] as const;

const heading = "type-title text-ink";

/** The professionals a structure shows: it invites one, withdraws, or stops showing them. */
export function StructureProfessionals({
	organizationId,
	professionals,
}: {
	organizationId: string;
	professionals: Professional[];
}) {
	const t = useTranslations("Structures.professionals");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const router = useRouter();
	const trpc = useTRPC();
	const invite = useMutation(trpc.structures.invite.mutationOptions());
	const remove = useMutation(trpc.structures.removeProfessional.mutationOptions());
	const [reference, setReference] = useState("");
	const [invalid, setInvalid] = useState<string | null>(null);
	const [sent, setSent] = useState<Result>(null);
	const [removed, setRemoved] = useState<Result>(null);

	const onInvite = (event: FormEvent) => {
		event.preventDefault();
		setSent(null);
		setInvalid(null);
		invite.mutate(
			{ organizationId, ref: reference.trim() },
			{
				onSuccess: () => {
					setReference("");
					setSent({ tone: "success", text: t("invited") });
					router.refresh();
				},
				onError: (error) => {
					if (error.data?.code === "TOO_MANY_REQUESTS") {
						setSent({ tone: "error", text: t("rateLimited") });
						return;
					}
					// A reference that designates no page is refused by the input's own check.
					const code = ERRORS.find((item) => item === error.message);
					if (code) setInvalid(t(`errors.${code}`));
					else if (error.data?.code === "BAD_REQUEST") setInvalid(t("errors.NOT_FOUND"));
					else setSent({ tone: "error", text: tCommon("failed") });
				},
			},
		);
	};

	return (
		<div className="flex max-w-3xl flex-col gap-12">
			<section aria-labelledby="professionals-invite" className="flex flex-col gap-4">
				<h2 id="professionals-invite" className={heading}>
					{t("inviteHeading")}
				</h2>
				<Form onSubmit={onInvite} className="flex flex-col gap-4" validationBehavior="aria">
					<TextField
						label={t("reference")}
						description={t("referenceHint")}
						value={reference}
						onChange={(value) => {
							setReference(value);
							setInvalid(null);
						}}
						isRequired
						maxLength={300}
						autoComplete="off"
						isInvalid={invalid !== null}
						errorMessage={invalid ?? undefined}
					/>
					<div>
						<Button intent="stamp" type="submit" isPending={invite.isPending}>
							{t("invite")}
						</Button>
					</div>
					<ActionStatus result={sent} className="min-h-0" />
				</Form>
			</section>
			<section aria-labelledby="professionals-list" className="flex flex-col gap-4">
				<h2 id="professionals-list" className={heading}>
					{t("listHeading")}
				</h2>
				{professionals.length === 0 ? (
					<p className="text-body text-ink">{t("empty")}</p>
				) : (
					<ul className="flex flex-col gap-6">
						{professionals.map((item) => (
							<li
								key={item.id}
								className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
							>
								<div className="flex flex-col">
									<Link
										href={{ pathname: "/praticien/[slug]", params: { slug: item.slug } }}
										className="link inline-flex min-h-11 items-center text-body"
									>
										{item.name}
									</Link>
									<span className="text-meta text-ink-muted">
										{[
											item.occupation,
											t(`status.${item.status as "pending" | "accepted" | "declined"}`, {
												date: format.dateTime(item.since, { dateStyle: "long" }),
											}),
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								</div>
								{item.status === "declined" ? null : (
									<Button
										intent="ink"
										aria-label={t(item.status === "accepted" ? "removeLabel" : "withdrawLabel", {
											name: item.name,
										})}
										isPending={remove.isPending && remove.variables?.linkId === item.id}
										onPress={() => {
											setRemoved(null);
											remove.mutate(
												{ organizationId, linkId: item.id },
												{
													onSuccess: () => {
														setRemoved({
															tone: "success",
															text: t(item.status === "accepted" ? "removed" : "withdrawn", {
																name: item.name,
															}),
														});
														router.refresh();
													},
													onError: () => setRemoved({ tone: "error", text: tCommon("failed") }),
												},
											);
										}}
									>
										{t(item.status === "accepted" ? "remove" : "withdraw")}
									</Button>
								)}
							</li>
						))}
					</ul>
				)}
				<ActionStatus result={removed} className="min-h-0" />
			</section>
		</div>
	);
}
