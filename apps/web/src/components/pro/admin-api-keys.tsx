"use client";

import {
	Badge,
	Button,
	Checkbox,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
	Form,
	Notice,
	TextField,
} from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";

const SCOPES = ["practitioners", "establishments", "duty", "places"] as const;
type Scope = (typeof SCOPES)[number];

const NUMBERS = ["quotaPerMinute", "quotaPerDay", "validDays"] as const;
const START = { organizationName: "", quotaPerMinute: "60", quotaPerDay: "5000", validDays: "365" };

/**
 * The keys of the API: who holds one, what it opens, how much it is used. A new key is printed
 * once, in the answer to its creation, and stopping one is asked twice.
 */
export function AdminApiKeys() {
	const t = useTranslations("ProApi.admin.keys");
	const format = useFormatter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const keys = useQuery(trpc.proApi.admin.keys.queryOptions());
	const [fields, setFields] = useState(START);
	const [scopes, setScopes] = useState<readonly Scope[]>(SCOPES);
	const [noScope, setNoScope] = useState(false);
	const [confirming, setConfirming] = useState<string | null>(null);
	const refresh = () =>
		void queryClient.invalidateQueries({ queryKey: trpc.proApi.admin.keys.queryKey() });
	const create = useMutation(
		trpc.proApi.admin.createKey.mutationOptions({
			onSuccess: () => {
				setFields(START);
				refresh();
			},
		}),
	);
	const revoke = useMutation(
		trpc.proApi.admin.revokeKey.mutationOptions({
			onSuccess: () => {
				setConfirming(null);
				refresh();
			},
		}),
	);
	const bind = (name: keyof typeof START) => ({
		name,
		value: fields[name],
		onChange: (value: string) => setFields((previous) => ({ ...previous, [name]: value })),
	});
	const day = (value: Date) => format.dateTime(new Date(value), { dateStyle: "medium" });

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setNoScope(scopes.length === 0);
		if (scopes.length === 0) return;
		create.mutate({
			organizationName: fields.organizationName,
			scopes: [...scopes],
			quotaPerMinute: Number(fields.quotaPerMinute),
			quotaPerDay: Number(fields.quotaPerDay),
			validDays: Number(fields.validDays),
		});
	};

	return (
		<div className="flex flex-col gap-8">
			{keys.isError || revoke.isError ? <Notice tone="error" title={t("failed")} /> : null}
			{keys.data && keys.data.length === 0 ? (
				<EmptyState title={t("empty")} headingLevel={3} />
			) : (
				<div className="relative overflow-x-auto">
					<DataTable caption={t("caption")} captionHidden>
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.organization")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.opens")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.use")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
							<DataTableHeaderCell>
								<span className="sr-only">{t("columns.actions")}</span>
							</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{(keys.data ?? []).map((key) => (
								<DataTableRow key={key.id}>
									<DataTableCell>
										<span className="block font-semibold text-ink">{key.organizationName}</span>
										<span className="block text-meta text-ink-muted tabular">{key.prefix}…</span>
									</DataTableCell>
									<DataTableCell className="text-meta">
										{format.list(key.scopes.map((scope) => t(`scopes.${scope}`)))}
									</DataTableCell>
									<DataTableCell className="text-meta tabular">
										<span className="block">
											{t("today", { count: key.requestsToday, quota: key.quotaPerDay })}
										</span>
										<span className="block">{t("month", { count: key.requestsMonth })}</span>
										<span className="block">{t("minute", { quota: key.quotaPerMinute })}</span>
									</DataTableCell>
									<DataTableCell>
										<Badge tone="ink">{t(`status.${key.status}`)}</Badge>
										<span className="block text-meta text-ink-muted">
											{t("until", { date: day(key.expiresAt) })}
										</span>
									</DataTableCell>
									<DataTableCell align="end">
										{key.status !== "active" ? null : confirming === key.id ? (
											<div className="flex flex-wrap justify-end gap-2">
												<Button intent="quiet" onPress={() => setConfirming(null)}>
													{t("keep")}
												</Button>
												<Button
													intent="ink"
													isDisabled={revoke.isPending}
													onPress={() => revoke.mutate({ id: key.id })}
												>
													{t("confirm", { name: key.organizationName })}
												</Button>
											</div>
										) : (
											<Button intent="quiet" onPress={() => setConfirming(key.id)}>
												{t("revoke")}
											</Button>
										)}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				</div>
			)}
			<div className="flex flex-col gap-4">
				<h3 className="type-subtitle text-ink">{t("createHeading")}</h3>
				{create.data ? (
					<Notice tone="success" title={t("createdTitle")}>
						<span className="flex flex-col gap-2">
							<span>{t("createdBody")}</span>
							<code className="select-all break-all tabular">{create.data.key}</code>
						</span>
					</Notice>
				) : null}
				{create.isError ? <Notice tone="error" title={t("createFailed")} /> : null}
				<Form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
					<TextField
						// A new field after each key: the emptied one would ask for a name at once.
						key={create.data?.key ?? "first"}
						{...bind("organizationName")}
						label={t("fields.organizationName")}
						minLength={2}
						maxLength={160}
						autoComplete="off"
						isRequired
					/>
					<fieldset
						className="flex flex-col gap-2"
						aria-describedby={noScope ? "api-key-scopes-error" : undefined}
					>
						<legend className="mb-2 font-semibold text-body text-ink">{t("fields.scopes")}</legend>
						{SCOPES.map((scope) => (
							<Checkbox
								key={scope}
								isSelected={scopes.includes(scope)}
								onChange={(selected) => {
									setNoScope(false);
									setScopes((previous) =>
										selected ? [...previous, scope] : previous.filter((item) => item !== scope),
									);
								}}
							>
								{t(`scopes.${scope}`)}
							</Checkbox>
						))}
						{noScope ? (
							<div id="api-key-scopes-error">
								<Notice tone="error" title={t("noScope")} />
							</div>
						) : null}
					</fieldset>
					{NUMBERS.map((name) => (
						<TextField
							key={name}
							{...bind(name)}
							label={t(`fields.${name}`)}
							inputMode="numeric"
							pattern="[1-9][0-9]{0,6}"
							autoComplete="off"
							inputClassName="tabular"
							isRequired
						/>
					))}
					<div>
						<Button
							intent="stamp"
							type="submit"
							isPending={create.isPending}
							pendingLabel={t("creating")}
						>
							{t("create")}
						</Button>
					</div>
				</Form>
			</div>
		</div>
	);
}
