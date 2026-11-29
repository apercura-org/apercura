import type { ButtonHTMLAttributes, Ref } from "react";
import { ChevronDownIcon, PinIcon } from "../icons";

/** The map apps of the "Directions" menu, in its order. */
export const PROVIDERS = ["openStreetMap", "appleMaps", "googleMaps"] as const;

/**
 * A quiet text control on a line of its own (a 44 px target), drawn as the text links are
 * (`linkStyles`, spelled out: the recipes would bring tailwind-variants to the client).
 */
export const quietLink = "link-base focus-ring inline-flex min-h-11 items-center gap-1.5 text-ink";

/**
 * The control that opens the "Directions" menu: a button drawn as a text link, with the pin
 * and the chevron. The same before the menu has loaded and after, so the swap is not seen.
 */
export function DirectionsTrigger({
	label,
	ref,
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	label: string;
	ref?: Ref<HTMLButtonElement>;
}) {
	return (
		<button {...props} ref={ref} type="button" className={quietLink}>
			<PinIcon className="inline size-[1.1em] align-[-0.15em]" />
			{label}
			<ChevronDownIcon className="inline size-[1em] align-[-0.1em]" />
		</button>
	);
}
