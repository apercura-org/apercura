"use client";

import { type ComponentType, useEffect, useState } from "react";
import type { TownEmbedFormProps } from "./town-embed-form";

/**
 * The form that prepares a town's snippet, loaded once the page is displayed: its combo box and
 * its API client are as heavy as the search's, and nothing above it waits for them.
 */
export function TownEmbed(props: TownEmbedFormProps) {
	const [Form, setForm] = useState<ComponentType<TownEmbedFormProps> | null>(null);
	useEffect(() => {
		import("./town-embed-form").then(
			({ default: Loaded }) => setForm(() => Loaded),
			// Offline or a failed chunk: the rest of the page says what the list is.
			() => {},
		);
	}, []);
	// The height of the form before a town is chosen, so the page below does not move.
	return <div className="min-h-32">{Form ? <Form {...props} /> : null}</div>;
}
