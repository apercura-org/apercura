/**
 * The class names of the controls the server draws like Astryx's (`styles/theme.css`, "Astryx's
 * controls, drawn by the server"): link buttons and badges. Plain strings, no runtime: a server
 * component prints them on an `<a>` or a `<span>`, and nothing ships to the browser. A text link
 * is `link` (primary text) or `link-muted` (secondary text), written as is.
 */

/**
 * A button's intent, named after what it does on the page. `stamp` is the accent (Astryx's
 * primary), reserved for the visitor's next step (search, book, call, confirm); `ink` is
 * Astryx's secondary, the default; `quiet` is Astryx's ghost, for actions inside dense rows.
 */
export type ButtonIntent = "stamp" | "ink" | "quiet";

/** `md` is 44 px, `lg` 52 px (Astryx's sizes in the Apercura theme), `icon` the 44 px square. */
export type ButtonSize = "md" | "lg" | "icon";

/** The Astryx variant each intent is drawn as. */
export const BUTTON_VARIANT = {
	stamp: "primary",
	ink: "secondary",
	quiet: "ghost",
} as const satisfies Record<ButtonIntent, "primary" | "secondary" | "ghost">;

const INTENT_CLASS: Record<ButtonIntent, string> = {
	stamp: "button button-primary",
	ink: "button",
	quiet: "button button-ghost",
};

const SIZE_CLASS: Record<ButtonSize, string> = { md: "", lg: " button-lg", icon: " button-icon" };

/** The classes of a link or a plain element drawn as Astryx's button. */
export function buttonClass(intent: ButtonIntent = "ink", size: ButtonSize = "md"): string {
	return INTENT_CLASS[intent] + SIZE_CLASS[size];
}

/** Badge tones: neutral (`ink`), the accent (`stamp`: verified, booked) and errors. */
export type BadgeTone = "ink" | "stamp" | "error";

const BADGE_CLASS: Record<BadgeTone, string> = {
	ink: "badge",
	stamp: "badge badge-accent",
	error: "badge badge-error",
};

export function badgeClass(tone: BadgeTone = "ink"): string {
	return BADGE_CLASS[tone];
}

type ClassValue = string | false | null | undefined;

/**
 * Joins class names, skipping the falsy ones. No merging: the control classes sit in the
 * components layer, under the utilities, so a utility given next to one of them wins; two
 * utilities that set the same property are not passed together.
 */
export function cn(...classes: ClassValue[]): string {
	return classes.filter(Boolean).join(" ");
}
