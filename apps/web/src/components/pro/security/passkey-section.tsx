"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Form,
	Notice,
	TextField,
} from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link, useRouter } from "~/i18n/navigation";
import { authClient } from "~/lib/auth-client";
import { SecuritySection, useAction, useContinueTo } from "./security-section";

/** Passkeys: the ones registered on the account, removable, and a form to add one. */
export function PasskeySection({ enrolling }: { enrolling: boolean }) {
	const t = useTranslations("auth");
	const continueTo = useContinueTo();
	const format = useFormatter();
	const router = useRouter();
	const { error, pending, run } = useAction();
	const passkeys = authClient.useListPasskeys();
	const [name, setName] = useState("");
	const [added, setAdded] = useState(false);

	const onAdd = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		void run(async () => {
			const result = await authClient.passkey.addPasskey({ name: name.trim() || undefined });
			if (!result?.error) {
				setName("");
				setAdded(true);
				await passkeys.refetch();
				router.refresh();
			}
			return result ?? null;
		});
	};

	const list = passkeys.data ?? [];

	return (
		<SecuritySection
			id="security-passkeys"
			title={t("security.passkeys.heading")}
			lead={t("security.passkeys.lead")}
		>
			{error ? <Notice tone="error" title={t(`errors.${error}`)} /> : null}
			{added ? (
				<Notice tone="success" title={t("security.passkeys.addedTitle")}>
					{enrolling ? (
						<Link href={continueTo} className="link">
							{t("security.continue")}
						</Link>
					) : null}
				</Notice>
			) : null}
			{list.length > 0 ? (
				<DataTable aria-labelledby="security-passkeys">
					<DataTableHeader>
						<DataTableHeaderCell>{t("security.passkeys.name")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("security.passkeys.added")}</DataTableHeaderCell>
						<DataTableHeaderCell>
							<span className="sr-only">{t("security.actions")}</span>
						</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{list.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>{item.name || t("security.passkeys.unnamed")}</DataTableCell>
								<DataTableCell className="tabular">
									{item.createdAt
										? format.dateTime(new Date(item.createdAt), { dateStyle: "medium" })
										: "—"}
								</DataTableCell>
								<DataTableCell align="end">
									<Button
										intent="quiet"
										isDisabled={pending}
										aria-label={t("security.passkeys.removeNamed", {
											name: item.name || t("security.passkeys.unnamed"),
										})}
										onPress={() =>
											void run(async () => {
												const result = await authClient.passkey.deletePasskey({ id: item.id });
												if (!result.error) {
													await passkeys.refetch();
												}
												return result;
											})
										}
									>
										{t("security.passkeys.remove")}
									</Button>
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			) : (
				<p className="text-body text-ink-muted">{t("security.passkeys.none")}</p>
			)}
			<Form onSubmit={onAdd}>
				<TextField
					name="passkeyName"
					label={t("security.passkeys.nameLabel")}
					description={t("security.passkeys.nameHint")}
					value={name}
					onChange={setName}
					maxLength={60}
				/>
				<div>
					<Button type="submit" intent="ink" isPending={pending} pendingLabel={t("common.pending")}>
						{t("security.passkeys.add")}
					</Button>
				</div>
			</Form>
		</SecuritySection>
	);
}
