"use client";

import { FileTrigger, Radio, RadioGroup } from "@apercura/ui";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import type { AppRouter } from "~/trpc/routers/_app";
import { CheckBadge, ClaimSection, errorKeys } from "./claim-section";

type ClaimData = inferRouterOutputs<AppRouter>["claims"]["get"];

const PERSON_KINDS = ["cps_card", "ordre_attestation"] as const;
/** A structure has one: the document that names its person in charge, or mandates them. */
const STRUCTURE_KINDS = ["structure_mandate"] as const;
type DocumentKind = (typeof PERSON_KINDS | typeof STRUCTURE_KINDS)[number];

/**
 * Proof by document: the documents sent so far, and while the claim is open, the kind of the
 * next one and its upload (PDF or image, checked by the server).
 */
export function ClaimDocuments({
	data,
	onError,
}: {
	data: ClaimData;
	/** The `Claim.errors` key of a failure, or null to clear it. */
	onError: (key: string | null) => void;
}) {
	const t = useTranslations("Claim");
	const format = useFormatter();
	const router = useRouter();
	const { claim, checks } = data;
	const kinds = data.isStructure ? STRUCTURE_KINDS : PERSON_KINDS;
	const [kind, setKind] = useState<DocumentKind>(kinds[0]);
	const [uploading, setUploading] = useState(false);

	const upload = async (files: FileList | null) => {
		const file = files?.[0];
		if (!file) return;
		setUploading(true);
		onError(null);
		const body = new FormData();
		body.set("kind", kind);
		body.set("file", file);
		try {
			const response = await fetch(`/api/pro/claims/${claim.id}/documents`, {
				method: "POST",
				body,
			});
			if (!response.ok) {
				const { error: code } = (await response.json().catch(() => ({}))) as { error?: string };
				onError(
					errorKeys.has(code ?? "")
						? (code as string)
						: response.status === 413
							? "BAD_DOCUMENT"
							: "generic",
				);
			} else {
				router.refresh();
			}
		} catch {
			onError("generic");
		} finally {
			setUploading(false);
		}
	};

	return (
		<ClaimSection
			id="claim-documents"
			title={t("methods.document.title")}
			status={<CheckBadge status={checks.document} />}
			lead={t(data.isStructure ? "structure.documentLead" : "methods.document.lead")}
		>
			{data.documents.length > 0 ? (
				<ul className="flex flex-col gap-2">
					{data.documents.map((document) => (
						<li key={document.id} className="flex flex-wrap items-baseline justify-between gap-2">
							<span className="text-body text-ink">
								{t(`documents.kind.${document.kind as DocumentKind}`)}
							</span>
							<span className="text-meta text-ink-muted tabular">
								{format.dateTime(new Date(document.createdAt), { dateStyle: "medium" })} ·{" "}
								{format.number(document.byteSize / 1024, { maximumFractionDigits: 0 })}{" "}
								{t("documents.kilobytes")}
							</span>
						</li>
					))}
				</ul>
			) : null}
			{claim.status === "open" ? (
				<div className="flex flex-col gap-4">
					{kinds.length > 1 ? (
						<RadioGroup
							label={t("documents.kindLabel")}
							value={kind}
							onChange={(value) => setKind(value as DocumentKind)}
						>
							{kinds.map((item) => (
								<Radio key={item} value={item}>
									{t(`documents.kind.${item}`)}
								</Radio>
							))}
						</RadioGroup>
					) : null}
					<div className="flex flex-col gap-2">
						<div>
							<FileTrigger
								acceptedFileTypes={["application/pdf", "image/jpeg", "image/png", "image/webp"]}
								onSelect={(files) => void upload(files)}
								isPending={uploading}
								pendingLabel={t("pending")}
							>
								{t("documents.add")}
							</FileTrigger>
						</div>
						<p className="text-meta text-ink-muted">{t("documents.hint")}</p>
					</div>
				</div>
			) : null}
		</ClaimSection>
	);
}
