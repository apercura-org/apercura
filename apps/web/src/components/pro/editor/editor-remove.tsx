"use client";

import { Button, Checkbox, Dialog, DialogTrigger, Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";
import { EditorSection } from "./editor-section";

/**
 * Removing the page (its owner only), or restoring it. Removing deletes the page's content: an
 * explicit confirmation first, and the server refuses the removal without the page's register
 * number sent back.
 */
export function EditorRemove({
	organizationId,
	nationalId,
	removed,
}: {
	organizationId: string;
	nationalId: string;
	removed: boolean;
}) {
	const t = useTranslations("Editor");
	const router = useRouter();
	const trpc = useTRPC();
	const setRemoved = useMutation(
		trpc.profile.setRemoved.mutationOptions({ onSuccess: () => router.refresh() }),
	);
	return (
		<EditorSection id="editor-remove" title={t("remove.title")} lead={t("remove.lead")}>
			{setRemoved.isError ? (
				<Notice
					tone="error"
					title={setRemoved.error.message === "BUSY" ? t("remove.busy") : t("failure.generic")}
				/>
			) : null}
			<div>
				{removed ? (
					<Button
						intent="ink"
						isPending={setRemoved.isPending}
						pendingLabel={t("pending")}
						onPress={() => setRemoved.mutate({ organizationId, removed: false })}
					>
						{t("remove.restore")}
					</Button>
				) : (
					<DialogTrigger>
						<Button intent="ink" isPending={setRemoved.isPending} pendingLabel={t("pending")}>
							{t("remove.action")}
						</Button>
						<Dialog
							role="alertdialog"
							title={t("remove.dialog.title")}
							closeLabel={t("remove.dialog.cancel")}
						>
							{({ close }) => (
								<RemovePageConfirmation
									onCancel={close}
									onConfirm={() => {
										close();
										setRemoved.mutate({ organizationId, removed: true, confirmRpps: nationalId });
									}}
								/>
							)}
						</Dialog>
					</DialogTrigger>
				)}
			</div>
		</EditorSection>
	);
}

/**
 * The confirmation of an owner's removal: what is deleted at once, how a restored page comes
 * back, and a checkbox to tick before the removal button works (no removal by a stray click).
 */
function RemovePageConfirmation({
	onConfirm,
	onCancel,
}: {
	onConfirm: () => void;
	onCancel: () => void;
}) {
	const t = useTranslations("Editor.remove.dialog");
	const [understood, setUnderstood] = useState(false);
	return (
		<div className="flex flex-col gap-5">
			<div className="flex max-w-[60ch] flex-col gap-3 text-body text-ink">
				<p>{t("intro")}</p>
				<ul className="list-disc ps-6">
					<li>{t("items.places")}</li>
					<li>{t("items.presentation")}</li>
					<li>{t("items.photo")}</li>
					<li>{t("items.fees")}</li>
					<li>{t("items.statistics")}</li>
				</ul>
				<p>{t("restore")}</p>
			</div>
			<Checkbox isSelected={understood} onChange={setUnderstood}>
				{t("understood")}
			</Checkbox>
			<div className="flex flex-wrap gap-3">
				<Button intent="ink" isDisabled={!understood} onPress={onConfirm}>
					{t("confirm")}
				</Button>
				<Button intent="quiet" onPress={onCancel}>
					{t("cancel")}
				</Button>
			</div>
		</div>
	);
}
