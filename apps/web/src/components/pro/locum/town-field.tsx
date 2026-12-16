"use client";

import { ComboBox, ListBoxItem } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTRPC } from "~/trpc/client";

export interface Town {
	id: number;
	name: string;
	departmentCode: string | null;
}

/** "Lille (59)": two towns of one name are told apart by their department. */
const townLabel = (town: Town) =>
	town.departmentCode ? `${town.name} (${town.departmentCode})` : town.name;

type Api = ReturnType<typeof useTRPC>;
const SOURCES = {
	locum: (trpc: Api) => trpc.locum.profile.towns,
	openings: (trpc: Api) => trpc.openings.towns,
	messaging: (trpc: Api) => trpc.messaging.towns,
};

/**
 * A French town, chosen from the directory's places by name or postcode. Emptying the field
 * clears the choice; a text that names no chosen town is invalid (`town` is null, `text` is not
 * empty) and the form says so.
 */
export function TownField({
	label,
	description,
	errorMessage,
	isInvalid,
	initial,
	onChange,
	source = "locum",
}: {
	label: string;
	description?: string;
	errorMessage: string;
	isInvalid?: boolean;
	initial: Town | null;
	onChange: (choice: { town: Town | null; text: string }) => void;
	/** The module asked for the towns: each may be switched off without the others. */
	source?: keyof typeof SOURCES;
}) {
	const trpc = useTRPC();
	const [input, setInput] = useState(initial ? townLabel(initial) : "");
	const [chosen, setChosen] = useState<Town | null>(initial);
	const [query, setQuery] = useState("");
	useEffect(() => {
		const text = input.trim();
		// The chosen town's own label is not a new search.
		if (chosen && text === townLabel(chosen)) return;
		const timer = window.setTimeout(() => setQuery(text), 250);
		return () => window.clearTimeout(timer);
	}, [input, chosen]);
	const suggestions = useQuery({
		...SOURCES[source](trpc).queryOptions({ q: query }),
		enabled: query.length >= 2,
		staleTime: 60_000,
	});
	const items = suggestions.data ?? [];
	return (
		<ComboBox
			label={label}
			description={description}
			isInvalid={isInvalid}
			errorMessage={errorMessage}
			inputValue={input}
			onInputChange={(text) => {
				setInput(text);
				const kept = chosen && text.trim() === townLabel(chosen) ? chosen : null;
				setChosen(kept);
				onChange({ town: kept, text: text.trim() });
			}}
			items={items}
			menuTrigger="input"
			allowsEmptyCollection
			onSelectionChange={(key) => {
				const town = items.find((item) => item.id === Number(key));
				if (!town) return;
				setChosen(town);
				setInput(townLabel(town));
				onChange({ town, text: townLabel(town) });
			}}
		>
			{(town) => (
				<ListBoxItem id={String(town.id)} textValue={townLabel(town)}>
					{townLabel(town)}
				</ListBoxItem>
			)}
		</ComboBox>
	);
}
