"use client";

import { Button, Form, Notice, TextAreaField } from "@apercura/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useTRPC } from "~/trpc/client";
import { fieldError, OptoutFields, useOptoutFields } from "../pro-api/optout-fields";

/** Adds an objection someone told us by phone, e-mail or letter. */
export function AdminOptoutAdd() {
	const t = useTranslations("ProApi.admin.optouts");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const state = useOptoutFields();
	const counts = useQuery(trpc.proApi.admin.optouts.queryOptions());
	const add = useMutation(
		trpc.proApi.admin.addOptout.mutationOptions({
			onSuccess: () => {
				state.clear();
				void queryClient.invalidateQueries({ queryKey: trpc.proApi.admin.optouts.queryKey() });
			},
		}),
	);
	const refused = fieldError(add.error?.message, (code) => t(`errors.${code}`));
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		add.mutate(state.values);
	};
	return (
		<div className="flex flex-col gap-6">
			{counts.data ? <p className="text-body text-ink">{t("counts", counts.data)}</p> : null}
			{add.isError && !refused ? (
				<Notice
					tone="error"
					title={t(add.error.message === "EMPTY" ? "errors.EMPTY" : "errors.generic")}
				/>
			) : null}
			{add.isSuccess ? <Notice tone="success" title={t("added")} /> : null}
			<Form
				onSubmit={onSubmit}
				validationErrors={refused ?? undefined}
				className="flex max-w-2xl flex-col gap-6"
			>
				<OptoutFields state={state} />
				<div>
					<Button intent="ink" type="submit" isPending={add.isPending} pendingLabel={t("adding")}>
						{t("add")}
					</Button>
				</div>
			</Form>
		</div>
	);
}

/**
 * The check before any sending: a list pasted from a spreadsheet, and which of its lines must go.
 * The lines are printed from what was pasted; the answer names them by number only.
 */
export function AdminOptoutCheck() {
	const t = useTranslations("ProApi.admin.check");
	const format = useFormatter();
	const trpc = useTRPC();
	const [list, setList] = useState("");
	const [checkedList, setCheckedList] = useState("");
	const check = useMutation(trpc.proApi.admin.checkList.mutationOptions());
	const lines = checkedList.split(/\r\n|\r|\n/);
	const result = check.data;
	const removed = new Set(result?.remove.map((item) => item.line));
	const kept = lines.filter((line, index) => line.trim() !== "" && !removed.has(index + 1));

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setCheckedList(list);
		check.mutate({ list });
	};
	return (
		<div className="flex flex-col gap-6">
			<Form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
				<TextAreaField
					name="list"
					label={t("list")}
					description={t("listHint")}
					value={list}
					onChange={setList}
					rows={10}
					isRequired
				/>
				<div>
					<Button
						intent="stamp"
						type="submit"
						isPending={check.isPending}
						pendingLabel={t("checking")}
					>
						{t("submit")}
					</Button>
				</div>
			</Form>
			{check.isError ? <Notice tone="error" title={t("failed")} /> : null}
			{result ? (
				<div className="flex flex-col gap-6">
					<Notice
						tone={result.remove.length === 0 ? "success" : "info"}
						title={t("result", { checked: result.checked, remove: result.remove.length })}
					>
						{result.unread.length > 0
							? t("unread", { count: result.unread.length, lines: result.unread.join(", ") })
							: null}
					</Notice>
					{result.remove.length > 0 ? (
						<section aria-labelledby="optout-remove" className="flex flex-col gap-2">
							<h3 id="optout-remove" className="type-subtitle text-ink">
								{t("removeHeading")}
							</h3>
							<ul className="flex flex-col gap-2 text-body text-ink">
								{result.remove.map((item) => (
									<li key={item.line} className="flex flex-col">
										<span className="break-words">
											{t("line", { line: item.line, text: lines[item.line - 1] ?? "" })}
										</span>
										<span className="text-meta text-ink-muted">
											{format.list(item.reasons.map((reason) => t(`reasons.${reason}`)))}
										</span>
									</li>
								))}
							</ul>
						</section>
					) : null}
					{result.remove.length > 0 && kept.length > 0 ? (
						<TextAreaField
							label={t("kept")}
							description={t("keptHint")}
							value={kept.join("\n")}
							rows={10}
							isReadOnly
						/>
					) : null}
				</div>
			) : null}
		</div>
	);
}
