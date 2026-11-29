"use client";

import "../astryx/styles";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { useEffect, useRef, useState } from "react";
import { AstryxIntl } from "../astryx/intl";
import { ArrowOutIcon } from "../icons";
import { directionsLinks } from "./directions";
import type { DirectionsMenuProps } from "./directions-menu";
import { DirectionsTrigger, PROVIDERS } from "./directions-trigger";

/**
 * The "Directions" menu itself, Astryx's dropdown of the three map apps. Loaded on demand by
 * `DirectionsMenu` (the dropdown and Astryx's layer runtime weigh about 70 KB of JavaScript, for
 * a menu most visitors never open), and mounted open: it takes over from the trigger that was
 * pressed, drawn the same, and returns the focus to it when it closes. Opened from the keyboard,
 * the focus goes to the first map app, as Astryx's own trigger does.
 */
export default function DirectionsDropdown({
	coordinates,
	label,
	providers,
	externalLabel,
	openedByKeyboard = false,
}: DirectionsMenuProps & { openedByKeyboard?: boolean }) {
	const links = directionsLinks(coordinates);
	const [isOpen, setOpen] = useState(true);
	// The pressed trigger was replaced by this one: the focus comes back to it, once.
	const focused = useRef(false);
	const menuId = useRef<string | null>(null);
	useEffect(() => {
		if (!openedByKeyboard) return;
		let frames = 0;
		let frame = 0;
		const focusFirst = () => {
			const item = menuId.current
				? document.getElementById(menuId.current)?.querySelector<HTMLElement>('[role="menuitem"]')
				: null;
			if (item) item.focus();
			else if (frames++ < 30) frame = requestAnimationFrame(focusFirst);
		};
		frame = requestAnimationFrame(focusFirst);
		return () => cancelAnimationFrame(frame);
	}, [openedByKeyboard]);
	return (
		<AstryxIntl>
			<DropdownMenu
				isMenuOpen={isOpen}
				onOpenChange={setOpen}
				renderTrigger={(trigger) => (
					<DirectionsTrigger
						{...trigger}
						label={label}
						ref={(element: HTMLButtonElement | null) => {
							trigger.ref(element);
							menuId.current = trigger["aria-controls"];
							if (!element || focused.current) return;
							focused.current = true;
							const active = document.activeElement;
							if (!active || active === document.body) element.focus({ preventScroll: true });
						}}
					/>
				)}
			>
				{PROVIDERS.map((provider) => (
					<DropdownMenuItem
						key={provider}
						href={links[provider]}
						rel="noopener noreferrer"
						label={
							<>
								{providers[provider]}
								<span className="sr-only"> ({externalLabel})</span>
							</>
						}
						endContent={<ArrowOutIcon />}
					/>
				))}
			</DropdownMenu>
		</AstryxIntl>
	);
}
