"use client";

import { Button, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageSection } from "~/components/page-frame";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../../agenda/agenda-shared";
import { type Result, useLocumText } from "../locum-shared";
import {
	type LocumHandover,
	type PracticeHandover,
	useHandoverError,
	useHandoverRefresh,
} from "./handover-shared";

/** The days the page prints with the locum's name. */
export function PublishedDays({ published }: { published: LocumHandover["published"] }) {
	const text = useLocumText({});
	return (
		<ul className="flex flex-col gap-1 text-body text-ink">
			{published.map(({ startsOn, endsOn }) => (
				<li key={startsOn} className="tabular">
					{text.period(startsOn, endsOn)}
				</li>
			))}
		</ul>
	);
}

/** Prints the replacement on the practitioner's page, or takes it off, in one press. */
export function PublicPage({
	handover,
	organizationId,
	canEngage,
}: {
	handover: PracticeHandover;
	organizationId: string;
	canEngage: boolean;
}) {
	const t = useTranslations("LocumHandover.publicPage");
	const trpc = useTRPC();
	const errorText = useHandoverError();
	const refresh = useHandoverRefresh();
	const publish = useMutation(trpc.locumHandover.publish.mutationOptions());
	const unpublish = useMutation(trpc.locumHandover.unpublish.mutationOptions());
	const [result, setResult] = useState<Result>(null);
	const { id: engagementId, locumName: name, published, nameConsent } = handover;
	const isPublished = published.length > 0;
	const confirmed = handover.status === "confirmed";

	const run = (action: typeof publish | typeof unpublish, done: "published" | "unpublished") =>
		action.mutate(
			{ organizationId, engagementId },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t(`done.${done}`) });
					void refresh();
				},
				onError: (error) => {
					setResult({ tone: "error", text: errorText(error) });
					void refresh();
				},
			},
		);

	return (
		<PageSection id="handover-page" title={t("heading")} intro={t("lead")}>
			<div className="flex flex-col gap-4">
				{isPublished ? (
					<>
						<p className="max-w-[65ch] text-body text-ink">{t("printed", { name })}</p>
						<PublishedDays published={published} />
						<p className="max-w-[65ch] text-meta text-ink-muted">
							{t(published.some((item) => item.blocksBooking) ? "bookingClosed" : "bookingOpen", {
								name,
							})}
						</p>
					</>
				) : (
					<p className="max-w-[65ch] text-body text-ink">
						{handover.wholeDays === 0
							? t("noWholeDay")
							: t(nameConsent ? "consentGiven" : "consentMissing", { name })}
					</p>
				)}
				{handover.wholeDays > 0 && handover.halfDays > 0 ? (
					<p className="max-w-[65ch] text-meta text-ink-muted">
						{t("halfDays", { count: handover.halfDays })}
					</p>
				) : null}
				{handover.pageOnline ? null : (
					<Notice tone="info" role="none">
						{t("offline")}
					</Notice>
				)}
				{canEngage ? (
					<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
						{isPublished ? (
							<Button
								intent="ink"
								isPending={unpublish.isPending}
								onPress={() => run(unpublish, "unpublished")}
							>
								{t("unpublish")}
							</Button>
						) : confirmed && nameConsent && handover.wholeDays > 0 ? (
							<Button
								intent="ink"
								isPending={publish.isPending}
								onPress={() => run(publish, "published")}
							>
								{t("publish")}
							</Button>
						) : null}
						<Link href={PRO_ROUTES.schedule} className="link inline-flex min-h-11 items-center">
							{t("absences")}
						</Link>
					</div>
				) : null}
				<ActionStatus result={result} />
			</div>
		</PageSection>
	);
}
