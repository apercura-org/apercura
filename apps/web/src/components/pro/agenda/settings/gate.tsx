"use client";

import { Badge, Button, buttonClass } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { ActionStatus, errorCode } from "../agenda-shared";
import type { Calendar, Overview } from "./settings-shared";

/** Long labels wrap on phones: give the stamp button's lines room inside its soft corners. */
const GATE_BUTTON = "h-auto py-3 text-start leading-snug whitespace-normal";

/** The one action that opens online booking, with honest reasons when it cannot yet. */
export function Gate({
	organizationId,
	calendar,
	requirements,
	ownPage = true,
	onChanged,
}: {
	organizationId: string;
	calendar: Calendar;
	requirements: Overview["requirements"];
	/** The reader edits the page the fees are stated on: not a structure, for its practitioners. */
	ownPage?: boolean;
	onChanged: () => Promise<unknown>;
}) {
	const t = useTranslations("Agenda.settings.gate");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const setStatus = useMutation(trpc.calendar.setStatus.mutationOptions());
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const hasType = calendar.types.some((type) => type.active);
	const hasHours =
		calendar.rules.length > 0 || calendar.exceptions.some((item) => item.kind === "open");
	const missing: ReactNode[] = [];
	for (const blocker of requirements.blockers) {
		if (blocker === "waitingPeriod" && requirements.bookingOpensAt) {
			missing.push(
				t("waitingPeriod", {
					date: format.dateTime(new Date(requirements.bookingOpensAt), { dateStyle: "long" }),
				}),
			);
		} else if (blocker !== "waitingPeriod") {
			missing.push(t(blocker));
		}
	}
	if (!hasType) missing.push(t("noType"));
	if (!hasHours) missing.push(t("noHours"));
	const pageBlockers = requirements.blockers.some(
		(blocker) => blocker === "fees" || blocker === "paymentMethods",
	);
	const status = calendar.status as "draft" | "open" | "paused";

	const change = (next: "open" | "paused") => {
		setResult(null);
		setStatus.mutate(
			{ organizationId, calendarId: calendar.id, status: next },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: next === "open" ? t("opened") : t("paused") });
					void onChanged();
				},
				onError: (error) =>
					setResult({
						tone: "error",
						text: errorCode(error) === "AGENDA_NOT_READY" ? t("missing") : tCommon("failed"),
					}),
			},
		);
	};

	return (
		<section aria-labelledby="settings-gate" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 id="settings-gate" className="type-title text-ink">
					{t("heading")}
				</h2>
				<p className="flex items-center gap-2 text-meta text-ink">
					<span>{t("statusLabel")}</span>
					<Badge>{t(`status.${status}`)}</Badge>
				</p>
			</div>
			{missing.length > 0 ? (
				<>
					<p className="text-body text-ink">{t("missing")}</p>
					<ul className="flex list-disc flex-col gap-1 ps-6 text-body text-ink">
						{missing.map((item, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a short, static list
							<li key={index}>{item}</li>
						))}
					</ul>
					{pageBlockers ? (
						<>
							<p className="max-w-[65ch] text-meta text-ink-muted">{t("deontology")}</p>
							{ownPage ? (
								<p>
									<Link href={PRO_ROUTES.pageEditor} className={buttonClass("ink")}>
										{t("editPage")}
									</Link>
								</p>
							) : null}
						</>
					) : null}
				</>
			) : status !== "open" ? (
				<p className="text-body text-ink">{t("ready")}</p>
			) : null}
			<div className="flex flex-wrap gap-3">
				{status === "open" ? (
					<Button
						intent="ink"
						isPending={setStatus.isPending}
						onPress={() => change("paused")}
						className={GATE_BUTTON}
					>
						{t("pause")}
					</Button>
				) : (
					<Button
						intent="stamp"
						isDisabled={missing.length > 0}
						isPending={setStatus.isPending}
						onPress={() => change("open")}
						className={GATE_BUTTON}
					>
						{t("open")}
					</Button>
				)}
			</div>
			{/* Space only while a message shows: nothing below it can jump. */}
			<ActionStatus result={result} className="min-h-0" />
		</section>
	);
}
