"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { PagePreview } from "../page-preview";

/**
 * The live preview beside the editor, the view's one container: the public page as the draft
 * would print it, with a quiet note while the draft is not saved. From 1024 px it stays in view
 * and scrolls on its own.
 */
export function EditorPreview({
	dirty,
	...preview
}: ComponentProps<typeof PagePreview> & { dirty: boolean }) {
	const t = useTranslations("Editor");
	return (
		<aside id="apercu" aria-labelledby="editor-preview-heading" className="min-w-0 lg:col-span-5">
			<div className="flex flex-col overflow-hidden rounded-panel border border-rule-soft lg:sticky lg:top-4 lg:max-h-[calc(100svh-2rem)]">
				<div className="flex items-baseline justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
					<h2 id="editor-preview-heading" className="type-subtitle text-ink">
						{t("preview.title")}
					</h2>
					{dirty ? (
						<span className="text-meta text-ink-muted" role="status">
							{t("preview.note")}
						</span>
					) : null}
				</div>
				{/* Scrolls on its own on wide screens; focusable so the keyboard can scroll it. */}
				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable from the keyboard.
					tabIndex={0}
					aria-labelledby="editor-preview-heading"
					className="p-4 focus-visible:-outline-offset-3 sm:p-6 lg:overflow-y-auto"
				>
					<PagePreview {...preview} />
				</section>
			</div>
		</aside>
	);
}
