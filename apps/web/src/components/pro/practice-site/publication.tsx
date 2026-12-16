"use client";

import { Button, buttonClass } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { EditorSection } from "../editor/editor-section";
import { type SaveResult, SaveStatus } from "../save-status";

const REASONS = ["LEGAL_REQUIRED", "PAGE_NOT_PUBLISHED", "TOO_MANY_REQUESTS"];

/** Preview, publish or take down, and download: all of them on the site as last saved. */
export function Publication({
	organizationId,
	published,
	saved,
	pagePublished,
	legalConfirmed,
	modified,
}: {
	organizationId: string;
	published: boolean;
	/** The site was saved once. */
	saved: boolean;
	pagePublished: boolean;
	/** As last saved. */
	legalConfirmed: boolean;
	/** Changes are waiting in the form. */
	modified: boolean;
}) {
	const t = useTranslations("PracticeSiteEditor.publication");
	const tEditor = useTranslations("Editor");
	const router = useRouter();
	const trpc = useTRPC();
	const publish = useMutation(trpc.practiceSite.publish.mutationOptions());
	const unpublish = useMutation(trpc.practiceSite.unpublish.mutationOptions());
	const [downloading, setDownloading] = useState(false);
	const [result, setResult] = useState<SaveResult>(null);
	const ready = saved && pagePublished && legalConfirmed;
	const api = `/api/pro/site/${encodeURIComponent(organizationId)}`;

	const refused = (reason: string | undefined) =>
		setResult({
			tone: "error",
			text: REASONS.includes(reason ?? "")
				? t(`failure.${reason as "LEGAL_REQUIRED"}`)
				: tEditor("failure.generic"),
		});
	const settle = (text: string) => ({
		onSuccess: () => {
			setResult({ tone: "success", text });
			router.refresh();
		},
		onError: (error: { message: string }) => refused(error.message),
	});

	// Fetched rather than linked: a refusal is said here, not in a file or a blank tab.
	const download = async () => {
		setDownloading(true);
		try {
			const response = await fetch(`${api}/export`);
			if (!response.ok) {
				refused(((await response.json().catch(() => null)) as { error?: string } | null)?.error);
				return;
			}
			const url = URL.createObjectURL(await response.blob());
			const link = document.createElement("a");
			link.href = url;
			link.download =
				/filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
				"site.zip";
			link.click();
			URL.revokeObjectURL(url);
			setResult({ tone: "success", text: t("downloaded") });
		} catch {
			refused(undefined);
		} finally {
			setDownloading(false);
		}
	};

	const state = !pagePublished
		? "page"
		: !saved
			? "unsaved"
			: modified
				? "modified"
				: !legalConfirmed
					? "legal"
					: published
						? "published"
						: "ready";

	return (
		<EditorSection id="publication" title={t("heading")} lead={t("lead")}>
			<div className="flex flex-wrap gap-3">
				{saved && pagePublished ? (
					<a href={`${api}/preview`} target="_blank" rel="noopener" className={buttonClass("ink")}>
						{t("preview")}
						<span className="sr-only"> {t("newTab")}</span>
					</a>
				) : null}
				{published ? (
					<Button
						onPress={() => unpublish.mutate({ organizationId }, settle(t("unpublished")))}
						isPending={unpublish.isPending}
						pendingLabel={tEditor("pending")}
					>
						{t("unpublish")}
					</Button>
				) : (
					<Button
						onPress={() => publish.mutate({ organizationId }, settle(t("published")))}
						isDisabled={!ready}
						isPending={publish.isPending}
						pendingLabel={tEditor("pending")}
						aria-describedby="publication-state"
					>
						{t("publish")}
					</Button>
				)}
				<Button
					onPress={download}
					isDisabled={!ready}
					isPending={downloading}
					pendingLabel={tEditor("pending")}
					aria-describedby="publication-state"
				>
					{t("download")}
				</Button>
			</div>
			<p id="publication-state" className="max-w-[60ch] text-meta text-ink-muted">
				{t(`state.${state}`)}
			</p>
			<SaveStatus result={result} />
		</EditorSection>
	);
}
