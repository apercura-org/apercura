"use client";

import { Button, FileTrigger } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { EditorSection } from "./editor-section";

/**
 * The page's photo: added, replaced or removed at once (outside the page's form), re-encoded
 * by the server. JPEG, PNG or WebP.
 */
export function EditorPhoto({
	organizationId,
	photoUrl,
	onPhotoUrl,
	onFailure,
	visibility,
}: {
	organizationId: string;
	photoUrl: string | null;
	onPhotoUrl: (url: string | null) => void;
	onFailure: (failure: string | null) => void;
	/** The switch that shows or hides the photo on the page. */
	visibility: ReactNode;
}) {
	const t = useTranslations("Editor");
	const router = useRouter();
	const trpc = useTRPC();
	const [busy, setBusy] = useState(false);
	const removePhoto = useMutation(
		trpc.profile.removePhoto.mutationOptions({ onSuccess: () => onPhotoUrl(null) }),
	);

	const upload = async (files: FileList | null) => {
		const file = files?.[0];
		if (!file) return;
		setBusy(true);
		onFailure(null);
		const body = new FormData();
		body.set("organizationId", organizationId);
		body.set("file", file);
		try {
			const response = await fetch("/api/pro/photo", { method: "POST", body });
			const result = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
			if (response.ok && result.url) {
				onPhotoUrl(result.url);
				router.refresh();
			} else {
				onFailure(result.error === "TOO_LARGE" ? "photoTooLarge" : "photoUnsupported");
			}
		} catch {
			onFailure("generic");
		} finally {
			setBusy(false);
		}
	};

	return (
		<EditorSection
			id="editor-photo"
			title={t("photo.title")}
			lead={t("photo.lead")}
			aside={visibility}
		>
			<div className="flex flex-wrap items-center gap-6">
				{photoUrl ? (
					// biome-ignore lint/performance/noImgElement: a small re-encoded WebP from our storage.
					<img
						src={photoUrl}
						alt={t("photo.current")}
						width={96}
						height={96}
						className="size-24 rounded-panel object-cover"
					/>
				) : (
					<p className="text-body text-ink-muted">{t("photo.none")}</p>
				)}
				<div className="flex flex-wrap gap-3">
					<FileTrigger
						acceptedFileTypes={["image/jpeg", "image/png", "image/webp"]}
						onSelect={(files) => void upload(files)}
						isPending={busy}
						pendingLabel={t("pending")}
					>
						{photoUrl ? t("photo.replace") : t("photo.add")}
					</FileTrigger>
					{photoUrl ? (
						<Button
							intent="quiet"
							isPending={removePhoto.isPending}
							pendingLabel={t("pending")}
							onPress={() => removePhoto.mutate({ organizationId })}
						>
							{t("photo.remove")}
						</Button>
					) : null}
				</div>
			</div>
			<p className="text-meta text-ink-muted">{t("photo.hint")}</p>
		</EditorSection>
	);
}
