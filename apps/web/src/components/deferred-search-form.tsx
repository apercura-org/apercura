"use client";

import {
	type ComponentType,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { type MarketCountry, marketOfSegment } from "~/i18n/locales";
import { searchFormId } from "~/lib/search-form-id";
import type { PopularListing, SearchFormProps } from "./search-form";

/*
 * The home search, and the search bar over the results, load their suggestions on first
 * interaction. The combo boxes
 * (React Aria), the class merger and the API client are most of the home
 * page's JavaScript, and evaluating them at load blocked the main thread for
 * longer than everything else on the page (Total Blocking Time). Until then
 * the form is the server-rendered plain GET form visitors without JavaScript
 * get, so typing and submitting work from the first paint.
 */

/** Events that announce a visitor about to use the form: hover, touch, focus, keys. */
const INTERACTIONS = ["pointerenter", "pointerdown", "touchstart", "focusin", "keydown"] as const;

/** What the visitor did in the plain form, carried over to the interactive one. */
interface Carried {
	who: string;
	where: string;
	/** The country chosen (`pays`). */
	market: MarketCountry | null;
	/** The text fields whose text the visitor changed from the one printed. */
	typed: { who: boolean; where: boolean };
	/** The focused control, as a selector inside the form, and its text selection. */
	focus: { selector: string; start: number | null; end: number | null } | null;
}

const fieldValue = (form: HTMLFormElement, name: string) => {
	const field = form.elements.namedItem(name);
	return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? field.value : "";
};

/**
 * Whether the visitor typed in a text field: seen typing since the page ran (`typed`), or, for
 * what was typed before (#159), its text differs from the one the page printed.
 */
const changed = (form: HTMLFormElement, name: string, typed: ReadonlySet<string>) => {
	const field = form.elements.namedItem(name);
	return (
		field instanceof HTMLInputElement && (typed.has(name) || field.value !== field.defaultValue)
	);
};

function carry(form: HTMLFormElement, typed: ReadonlySet<string>): Carried {
	const active = document.activeElement;
	let focus: Carried["focus"] = null;
	if (active instanceof HTMLInputElement && active.name && form.contains(active)) {
		focus = {
			selector: `input[name="${active.name}"]`,
			start: active.selectionStart,
			end: active.selectionEnd,
		};
	} else if (active instanceof HTMLSelectElement && active.name && form.contains(active)) {
		focus = { selector: `select[name="${active.name}"]`, start: null, end: null };
	} else if (
		active instanceof HTMLButtonElement &&
		active.type === "submit" &&
		form.contains(active)
	) {
		focus = { selector: 'button[type="submit"]', start: null, end: null };
	}
	return {
		who: fieldValue(form, "quoi"),
		where: fieldValue(form, "ou"),
		market: marketOfSegment(fieldValue(form, "pays")),
		typed: { who: changed(form, "quoi", typed), where: changed(form, "ou", typed) },
		focus,
	};
}

/**
 * Prints `children` (the plain form, `BookletSearch` with the same ids and
 * classes) and, on first interaction, loads `SearchForm` and puts it in its
 * place in one synchronous commit, with the typed text, the focused control
 * and its selection carried over: what the visitor typed in the plain form is
 * suggested for at once, as if just typed (#159). Rendered on the client (a
 * client-side navigation), it waits for an interaction too.
 */
export function DeferredSearchForm({
	idPrefix,
	popular,
	compact,
	hero,
	fixedWho,
	defaultPlaceId,
	onlyNewPatients,
	children,
}: {
	idPrefix: string;
	/** The market's most common listings, suggested by an empty "Qui ?". */
	popular?: readonly PopularListing[];
	/** The tighter search bar over the results. */
	compact?: boolean;
	/** The homes' joined, raised bar on the hero band. */
	hero?: boolean;
	/** A specialty hub's search: its specialty, sent as `quoi`; only "Où ?" is asked. */
	fixedWho?: string;
	/** The place chosen among homonyms (`lieu`), printed by the results page. */
	defaultPlaceId?: number;
	/** The results keep only those who take new patients (`nouveaux`). */
	onlyNewPatients?: boolean;
	/** The plain form shown until the interactive one is loaded. */
	children: ReactNode;
}) {
	const formId = searchFormId(idPrefix);
	const [Form, setForm] = useState<ComponentType<SearchFormProps> | null>(null);
	const carried = useRef<Carried | null>(null);

	useEffect(() => {
		const form = document.getElementById(formId);
		if (Form || !(form instanceof HTMLFormElement)) return;
		let cancelled = false;
		// The fields typed in while the interactive form loads, even back to their printed text.
		const typed = new Set<string>();
		const record = (event: Event) => {
			if (event.target instanceof HTMLInputElement) typed.add(event.target.name);
		};
		form.addEventListener("input", record, { passive: true });
		const stop = () => {
			for (const type of INTERACTIONS) form.removeEventListener(type, start);
		};
		function start() {
			stop();
			import("./search-form-hydrated").then(
				({ default: Loaded }) => {
					if (cancelled) return;
					// Read and swap in the same task: nothing typed in between is lost.
					carried.current = carry(form as HTMLFormElement, typed);
					flushSync(() => setForm(() => Loaded));
				},
				// Offline or a failed chunk: the plain form keeps working.
				() => {},
			);
		}
		if (form.contains(document.activeElement)) start();
		else for (const type of INTERACTIONS) form.addEventListener(type, start, { passive: true });
		return () => {
			cancelled = true;
			stop();
			form.removeEventListener("input", record);
		};
	}, [formId, Form]);

	// Focus moves to the same control of the new form before the browser paints.
	useLayoutEffect(() => {
		const focus = carried.current?.focus;
		if (!Form || !focus) return;
		const target = document.getElementById(formId)?.querySelector<HTMLElement>(focus.selector);
		target?.focus();
		if (target instanceof HTMLInputElement && focus.start !== null && focus.end !== null) {
			target.setSelectionRange(focus.start, focus.end);
		}
	}, [Form, formId]);

	if (!Form) return children;
	return (
		<Form
			idPrefix={idPrefix}
			landmark={false}
			defaultWho={carried.current?.who}
			defaultWhere={carried.current?.where}
			defaultMarket={carried.current?.market ?? undefined}
			typed={carried.current?.typed}
			popular={popular}
			compact={compact}
			hero={hero}
			fixedWho={fixedWho}
			defaultPlaceId={defaultPlaceId}
			onlyNewPatients={onlyNewPatients}
		/>
	);
}
