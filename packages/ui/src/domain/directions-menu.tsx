"use client";

import "../astryx/styles";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Link as AstryxLink } from "@astryxdesign/core/Link";
import { AstryxIntl } from "../astryx/intl";
import { Link } from "../components/link";
import { ArrowOutIcon, ChevronDownIcon, PinIcon } from "../icons";
import { type Coordinates, directionsLinks } from "./directions";

export interface DirectionsMenuProps {
	coordinates: Coordinates;
	/** The trigger's words, e.g. "Directions". */
	label: string;
	/** Each map app's name, in the page language. */
	providers: { openStreetMap: string; appleMaps: string; googleMaps: string };
	/** Screen-reader suffix for links that leave the site, e.g. "opens another site". */
	externalLabel: string;
}

const PROVIDERS = ["openStreetMap", "appleMaps", "googleMaps"] as const;

/** A quiet text control on a line of its own: a 44 px target. */
const quiet = "inline-flex min-h-11 items-center gap-1.5";

/**
 * "Directions": one quiet menu of the three common map apps, opened from a text link. Each row
 * is a plain link to the app, which picks the start point: no key, no script, no tracking.
 *
 * The menu needs JavaScript. Without it (no `data-js` on `<html>`, which /theme.js sets before
 * the first paint) the three links are printed instead, on one line; with it they are
 * `display: none`, so a screen reader meets them once, in the menu.
 */
export function DirectionsMenu({
	coordinates,
	label,
	providers,
	externalLabel,
}: DirectionsMenuProps) {
	const links = directionsLinks(coordinates);
	return (
		<>
			<div className="hidden [html[data-js]_&]:block">
				<AstryxIntl>
					<DropdownMenu
						renderTrigger={(trigger) => (
							<AstryxLink
								{...trigger}
								type="inherit"
								color="inherit"
								hasUnderline
								className={quiet}
							>
								<PinIcon className="me-1.5 inline size-[1.1em] align-[-0.15em]" />
								{label}
								<ChevronDownIcon className="ms-1 inline size-[1em] align-[-0.1em]" />
							</AstryxLink>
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
			</div>
			<p className="flex flex-wrap items-center gap-x-4 [html[data-js]_&]:hidden">
				<span className="text-ink-muted">{label}</span>
				{PROVIDERS.map((provider) => (
					<Link
						key={provider}
						href={links[provider]}
						rel="noopener noreferrer"
						externalLabel={externalLabel}
						className={quiet}
					>
						{providers[provider]}
					</Link>
				))}
			</p>
		</>
	);
}
