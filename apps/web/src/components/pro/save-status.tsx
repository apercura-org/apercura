"use client";

import { Notice } from "@apercura/ui";

export type SaveResult = { tone: "success" | "error"; text: string } | null;

/** What the last save did. The live region is there before its text, so it is announced. */
export function SaveStatus({ result }: { result: SaveResult }) {
	return (
		<div aria-live="polite">
			{result ? (
				<Notice tone={result.tone} title={result.text} role="none" className="max-w-[60ch]" />
			) : null}
		</div>
	);
}
