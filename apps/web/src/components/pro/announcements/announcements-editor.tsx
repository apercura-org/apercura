"use client";

import { Badge, Button } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { civilDateText } from "~/lib/schedule-text";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EditorSection } from "../editor/editor-section";
import { type SaveResult, SaveStatus } from "../save-status";
import {
	AnnouncementDialog,
	type AnnouncementTemplate,
	type OpenAnnouncement,
} from "./announcement-dialog";

export type AnnouncementsData = inferRouterOutputs<AppRouter>["announcements"]["get"];
export type EditedAnnouncement = AnnouncementsData["announcements"][number];

/**
 * `/pro/horaires`, "Information for patients": the announcements shown or to come, in the order
 * the page prints them, each with its state, and a dialog to write one, from a template or not.
 */
export function AnnouncementsEditor({
	organizationId,
	data,
	templates,
}: {
	organizationId: string;
	data: AnnouncementsData;
	/** In the language of the page they are printed on. */
	templates: readonly AnnouncementTemplate[];
}) {
	const t = useTranslations("Announcements.editor");
	const tEditor = useTranslations("Editor");
	const locale = useLocale();
	const router = useRouter();
	const trpc = useTRPC();
	const remove = useMutation(trpc.announcements.delete.mutationOptions());
	const [open, setOpen] = useState<OpenAnnouncement>(null);
	const [result, setResult] = useState<SaveResult>(null);
	const addButton = useRef<HTMLButtonElement>(null);
	const full = data.announcements.length >= data.limit;

	const onDelete = (id: number) => {
		setResult(null);
		remove.mutate(
			{ organizationId, id },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("deleted") });
					// The button pressed leaves with its row.
					addButton.current?.focus();
					router.refresh();
				},
				onError: () => setResult({ tone: "error", text: tEditor("failure.generic") }),
			},
		);
	};

	return (
		<EditorSection
			id="announcements"
			title={t("heading")}
			lead={`${t("lead", { max: data.limit })} ${t("rules")}`}
		>
			{data.announcements.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-6">
					{data.announcements.map((announcement) => (
						<li
							key={announcement.id}
							className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"
						>
							<div className="flex min-w-0 max-w-[60ch] flex-col gap-1">
								<p className="font-display text-body font-semibold text-ink">
									{announcement.title}
								</p>
								<p className="text-meta text-ink-muted">{t(`kinds.${announcement.kind}`)}</p>
								<p className="flex flex-wrap gap-2">
									<Badge>
										{announcement.phase === "shown"
											? t("status.shown")
											: t("status.scheduled", {
													date: civilDateText(announcement.startsOn, locale),
												})}
									</Badge>
									{announcement.pinned ? <Badge>{t("status.pinned")}</Badge> : null}
								</p>
							</div>
							<div className="-ms-3 flex flex-wrap gap-x-1">
								<Button
									intent="quiet"
									aria-label={`${t("edit")}, ${announcement.title}`}
									aria-haspopup="dialog"
									onPress={() => {
										setResult(null);
										setOpen({ announcement });
									}}
								>
									{t("edit")}
								</Button>
								<Button
									intent="quiet"
									aria-label={`${t("delete")}, ${announcement.title}`}
									isPending={remove.isPending && remove.variables?.id === announcement.id}
									pendingLabel={tEditor("pending")}
									onPress={() => onDelete(announcement.id)}
								>
									{t("delete")}
								</Button>
							</div>
						</li>
					))}
				</ul>
			)}
			<div className="flex flex-col gap-2">
				<div>
					<Button
						ref={addButton}
						intent="ink"
						aria-haspopup="dialog"
						isDisabled={full}
						aria-describedby={full ? "announcements-full" : undefined}
						onPress={() => {
							setResult(null);
							setOpen({ announcement: null });
						}}
					>
						{t("add")}
					</Button>
				</div>
				{full ? (
					<p id="announcements-full" className="text-meta text-ink-muted">
						{t("limitReached", { max: data.limit })}
					</p>
				) : null}
			</div>
			<SaveStatus result={result} />
			<AnnouncementDialog
				organizationId={organizationId}
				data={data}
				templates={templates}
				open={open}
				onClose={() => setOpen(null)}
				onSaved={() => {
					setOpen(null);
					setResult({ tone: "success", text: t("saved") });
					router.refresh();
				}}
			/>
		</EditorSection>
	);
}
