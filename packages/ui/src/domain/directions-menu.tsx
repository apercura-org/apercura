"use client";

import { type ComponentType, type MouseEvent, useState } from "react";
import { ArrowOutIcon } from "../icons";
import { type Coordinates, directionsLinks } from "./directions";
import { DirectionsTrigger, PROVIDERS, quietLink } from "./directions-trigger";

export interface DirectionsMenuProps {
	coordinates: Coordinates;
	/** The trigger's words, e.g. "Directions". */
	label: string;
	/** Each map app's name, in the page language. */
	providers: { openStreetMap: string; appleMaps: string; googleMaps: string };
	/** Screen-reader suffix for links that leave the site, e.g. "opens another site". */
	externalLabel: string;
}

type DropdownProps = DirectionsMenuProps & { openedByKeyboard?: boolean };

/** Astryx's dropdown, fetched once for the page and shared by every place's menu. */
let dropdown: Promise<ComponentType<DropdownProps>> | null = null;
const loadDropdown = () => {
	dropdown ??= import("./directions-dropdown").then((module) => module.default);
	return dropdown;
};

/**
 * "Directions": one quiet menu of the three common map apps, opened from a text link. Each row
 * is a plain link to the app, which picks the start point: no key, no script, no tracking.
 *
 * The menu needs JavaScript. Without it (no `data-js` on `<html>`, which /theme.js sets before
 * the first paint) the three links are printed instead, on one line; with it they are
 * `display: none`, so a screen reader meets them once, in the menu.
 *
 * Astryx's dropdown is not in the page's JavaScript: the trigger is a plain button, and the
 * dropdown is fetched when the pointer or the focus comes to it, then mounted open on the press
 * (`directions-dropdown.tsx`).
 */
export function DirectionsMenu(props: DirectionsMenuProps) {
	const { coordinates, label, providers, externalLabel } = props;
	const links = directionsLinks(coordinates);
	const [Dropdown, setDropdown] = useState<ComponentType<DropdownProps> | null>(null);
	const [byKeyboard, setByKeyboard] = useState(false);
	const warm = () => void loadDropdown();
	// A click with no pointer behind it (`detail` 0) is Enter or Space on the button.
	const open = (event: MouseEvent<HTMLButtonElement>) => {
		const keyboard = event.detail === 0;
		void loadDropdown().then((component) => {
			setByKeyboard(keyboard);
			setDropdown(() => component);
		});
	};
	return (
		<>
			<div className="hidden [html[data-js]_&]:block">
				{Dropdown ? (
					<Dropdown {...props} openedByKeyboard={byKeyboard} />
				) : (
					<DirectionsTrigger
						label={label}
						aria-haspopup="menu"
						aria-expanded={false}
						onPointerEnter={warm}
						onPointerDown={warm}
						onFocus={warm}
						onClick={open}
					/>
				)}
			</div>
			<p className="flex flex-wrap items-center gap-x-4 [html[data-js]_&]:hidden">
				<span className="text-ink-muted">{label}</span>
				{PROVIDERS.map((provider) => (
					<a key={provider} href={links[provider]} rel="noopener noreferrer" className={quietLink}>
						{providers[provider]}
						<ArrowOutIcon className="ms-1 inline size-[0.85em] align-[-0.05em]" />
						<span className="sr-only"> ({externalLabel})</span>
					</a>
				))}
			</p>
		</>
	);
}
