"use client";

import { Button, Notice } from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";

/**
 * The foot of the page's form, kept in view while the form scrolls: the outcome of the last
 * save, the view's one accent button (save, which publishes once the page is published), and
 * when the page was last saved.
 */
export function EditorSaveBar({
	failure,
	saved,
	published,
	updatedAt,
	isPending,
}: {
	failure: string | null;
	saved: boolean;
	published: boolean;
	updatedAt: string | Date | null;
	isPending: boolean;
}) {
	const t = useTranslations("Editor");
	const format = useFormatter();
	return (
		<div className="sticky bottom-0 z-10 flex flex-col gap-3 bg-paper py-4">
			{failure ? (
				<Notice tone="error" title={t(`failure.${failure}` as never)} />
			) : saved ? (
				<Notice tone="success" title={published ? t("saved") : t("savedDraft")} role="status" />
			) : null}
			<div className="flex flex-wrap items-center gap-4">
				<Button
					intent="stamp"
					type="submit"
					size="lg"
					isPending={isPending}
					pendingLabel={t("pending")}
				>
					{t("save")}
				</Button>
				{updatedAt ? (
					<p className="text-meta text-ink-muted">
						{t("lastSaved", {
							date: format.dateTime(new Date(updatedAt), {
								dateStyle: "medium",
								timeStyle: "short",
							}),
						})}
					</p>
				) : null}
			</div>
		</div>
	);
}
