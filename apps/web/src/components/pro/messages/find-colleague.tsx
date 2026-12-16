"use client";

import { Button, buttonClass, Form, ListBoxItem, Select, TextField } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link } from "~/i18n/navigation";
import type { ColleagueLabels } from "~/lib/colleague-labels";
import { useTRPC } from "~/trpc/client";
import { type Town, TownField } from "../locum/town-field";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { colleagueLine } from "./colleague-line";
import { useMessagingError } from "./messages-shared";

const ALL = "all";
/** What the server returns at most: past it, the name must be completed. */
const MOST = 20;

/** Colleagues by name, with what their public page prints, and nothing more. */
export function FindColleague({ labels }: { labels: ColleagueLabels }) {
	const t = useTranslations("Messaging.find");
	const errorText = useMessagingError();
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const [name, setName] = useState("");
	const [profession, setProfession] = useState(ALL);
	const [town, setTown] = useState<{ town: Town | null; text: string }>({ town: null, text: "" });
	const [submitted, setSubmitted] = useState(false);
	const [asked, setAsked] = useState<{
		q: string;
		professionCode: string | null;
		placeId: number | null;
	} | null>(null);
	const search = useQuery({
		...trpc.messaging.search.queryOptions(asked ?? { q: "" }),
		enabled: asked !== null,
		staleTime: 60_000,
	});
	const shortName = name.trim().length < 2;
	const wrongTown = town.town === null && town.text !== "";
	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (shortName || wrongTown) {
			focusInvalid();
			return;
		}
		setAsked({
			q: name.trim(),
			professionCode: profession === ALL ? null : profession,
			placeId: town.town?.id ?? null,
		});
	};
	const found = search.data;
	const outcome = !asked
		? ""
		: search.isError
			? errorText(search.error)
			: !found
				? t("searching")
				: found.length === 0
					? t("none")
					: found.length < MOST
						? t("count", { count: found.length })
						: t("most", { count: MOST });
	return (
		<div className="flex max-w-3xl flex-col gap-8">
			<div ref={form}>
				<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
					<TextField
						label={t("name")}
						description={t("nameHint")}
						value={name}
						onChange={setName}
						maxLength={80}
						autoComplete="off"
						isRequired
						isInvalid={submitted && shortName}
						errorMessage={t("nameInvalid")}
					/>
					<div className="grid gap-4 sm:grid-cols-2">
						<Select
							label={t("profession")}
							selectedKey={profession}
							onSelectionChange={(key) => key !== null && setProfession(String(key))}
						>
							{[
								<ListBoxItem key={ALL} id={ALL}>
									{t("allProfessions")}
								</ListBoxItem>,
								...labels.professions.map(({ code, label }) => (
									<ListBoxItem key={code} id={code}>
										{label}
									</ListBoxItem>
								)),
							]}
						</Select>
						<TownField
							label={t("town")}
							errorMessage={t("townInvalid")}
							isInvalid={submitted && wrongTown}
							initial={null}
							onChange={setTown}
							source="messaging"
						/>
					</div>
					<div>
						<Button intent="stamp" type="submit" isPending={search.isFetching}>
							{t("submit")}
						</Button>
					</div>
				</Form>
			</div>
			<section aria-labelledby="colleagues" className="flex flex-col gap-4">
				<h2 id="colleagues" className={asked ? "type-title text-ink" : "sr-only"}>
					{t("results")}
				</h2>
				<p role="status" className="max-w-[65ch] text-body text-ink">
					{outcome}
				</p>
				{found && found.length > 0 ? (
					<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
						{found.map((person) => (
							<li
								key={person.slug}
								className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3"
							>
								<div className="flex min-w-0 flex-col">
									<span className="font-semibold text-body text-ink">{person.name}</span>
									<span className="text-meta text-ink-muted">{colleagueLine(labels, person)}</span>
								</div>
								<Link
									href={{ pathname: "/pro/messagerie/nouveau", query: { a: person.slug } }}
									aria-label={t("writeTo", { name: person.name })}
									className={buttonClass("ink")}
								>
									{t("write")}
								</Link>
							</li>
						))}
					</ul>
				) : null}
			</section>
		</div>
	);
}
