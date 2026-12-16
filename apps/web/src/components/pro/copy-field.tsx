"use client";

import { Button, TextAreaField, TextField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

/** A read-only value with a copy button whose result is announced. */
export function CopyField({
	label,
	description,
	value,
	multiline = false,
}: {
	label: string;
	description?: string;
	value: string;
	multiline?: boolean;
}) {
	const t = useTranslations("Share");
	const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
	const timer = useRef<number | undefined>(undefined);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(value);
			setStatus("copied");
		} catch {
			setStatus("failed");
		}
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setStatus("idle"), 4_000);
	};
	return (
		<div className="flex flex-col gap-2">
			{multiline ? (
				<TextAreaField
					label={label}
					description={description}
					value={value}
					isReadOnly
					rows={4}
					className="font-mono"
				/>
			) : (
				<TextField label={label} description={description} value={value} isReadOnly />
			)}
			<div className="flex flex-wrap items-center gap-3">
				<Button intent="ink" onPress={copy}>
					{t("copy")}
				</Button>
				<span role="status" className="text-meta text-ink">
					{status === "copied" ? t("copied") : status === "failed" ? t("copyFailed") : ""}
				</span>
			</div>
		</div>
	);
}
