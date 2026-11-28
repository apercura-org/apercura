import type { ReactNode } from "react";
import type { Coordinates } from "./directions";
import { DirectionsMenu } from "./directions-menu";

export interface PlaceProps {
	/** The place's name, e.g. "Cabinet du Dr Exemple". */
	name: string;
	/** Address lines, as printed. */
	address: readonly string[];
	headingLevel?: 2 | 3 | 4;
	/** Its facts (a `FactList`: type, phone, establishment). */
	children?: ReactNode;
	/** With coordinates, a "Directions" menu of the three common map apps. */
	directions?: {
		coordinates: Coordinates;
		label: string;
		providers: { openStreetMap: string; appleMaps: string; googleMaps: string };
		externalLabel: string;
	} | null;
	/** The map, under the rest. */
	map?: ReactNode;
}

/**
 * A place of practice, unboxed: its name and address, its facts, the way there, and a map.
 * Spacing alone sets it apart from the next place.
 */
export function Place({ name, address, headingLevel = 3, children, directions, map }: PlaceProps) {
	const Heading = `h${headingLevel}` as const;
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<Heading className="type-subtitle text-ink">{name}</Heading>
				<address className="text-body text-ink not-italic">
					{address.map((line) => (
						<span key={line} className="block">
							{line}
						</span>
					))}
				</address>
			</div>
			{children}
			{directions ? <DirectionsMenu {...directions} /> : null}
			{map}
		</div>
	);
}
