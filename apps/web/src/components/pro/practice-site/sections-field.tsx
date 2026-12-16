"use client";

import type { PracticeSiteSection, PracticeSiteSectionKind } from "@apercura/core/practice-site";
import { Button, Checkbox, ChevronDownIcon } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

/**
 * The sections of the site, each shown or not, moved one place at a time: two buttons rather than
 * a drag, which a keyboard, a switch or a trembling hand cannot do.
 */
export function SectionsField({
	sections,
	filled,
	labelledBy,
	onChange,
}: {
	sections: readonly PracticeSiteSection[];
	/** What the page has something to say about today: the others are left out of the site. */
	filled: readonly PracticeSiteSectionKind[];
	labelledBy: string;
	onChange: (sections: PracticeSiteSection[]) => void;
}) {
	const t = useTranslations("PracticeSiteEditor.sections");
	const list = useRef<HTMLUListElement>(null);
	const [moved, setMoved] = useState<{ kind: string; direction: "up" | "down" } | null>(null);

	// A moved row keeps its focus: the browser drops it when the row changes place in the page.
	useEffect(() => {
		if (!moved) return;
		list.current
			?.querySelector<HTMLElement>(`[data-move="${moved.kind}-${moved.direction}"]`)
			?.focus();
	}, [moved]);

	const move = (index: number, direction: "up" | "down") => {
		const target = direction === "up" ? index - 1 : index + 1;
		const section = sections[index];
		const other = sections[target];
		if (!section || !other) return;
		const next = [...sections];
		next[target] = section;
		next[index] = other;
		onChange(next);
		setMoved({ kind: section.kind, direction });
	};
	const position = moved ? sections.findIndex(({ kind }) => kind === moved.kind) : -1;

	return (
		<>
			<ul ref={list} aria-labelledby={labelledBy} className="flex flex-col gap-1">
				{sections.map(({ kind, visible }, index) => {
					const name = t(`kinds.${kind}`);
					return (
						<li key={kind} className="flex items-start justify-between gap-3">
							<div className="min-w-0 flex-1 py-2">
								<Checkbox
									isSelected={visible}
									onChange={(selected) =>
										onChange(
											sections.map((section) =>
												section.kind === kind ? { kind, visible: selected } : section,
											),
										)
									}
								>
									{name}
								</Checkbox>
								{visible && !filled.includes(kind) ? (
									<p className="ps-8 text-meta text-ink-muted">{t("empty")}</p>
								) : null}
							</div>
							<span className="flex shrink-0">
								<Button
									intent="quiet"
									size="icon"
									aria-label={t("up", { section: name })}
									data-move={`${kind}-up`}
									isDisabled={index === 0}
									onPress={() => move(index, "up")}
								>
									<ChevronDownIcon className="size-5 rotate-180" />
								</Button>
								<Button
									intent="quiet"
									size="icon"
									aria-label={t("down", { section: name })}
									data-move={`${kind}-down`}
									isDisabled={index === sections.length - 1}
									onPress={() => move(index, "down")}
								>
									<ChevronDownIcon className="size-5" />
								</Button>
							</span>
						</li>
					);
				})}
			</ul>
			<p aria-live="polite" className="sr-only">
				{moved && position >= 0
					? t("moved", {
							section: t(`kinds.${moved.kind as PracticeSiteSectionKind}`),
							position: position + 1,
							total: sections.length,
						})
					: null}
			</p>
		</>
	);
}
