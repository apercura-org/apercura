import type { ReactNode } from "react";
import { cn } from "../controls";

/** The page's state, as an ink treatment of its stamp. */
export type StampInk = "outlined" | "solid" | "hatched";

/** What a page's status looks like as a stamp: unclaimed, claimed (being checked), verified. */
export function stampInkOf(status: "unclaimed" | "claimed" | "verified"): StampInk {
	return status === "verified" ? "solid" : status === "claimed" ? "hatched" : "outlined";
}

export interface StampProps {
	ink: StampInk;
	/** The stamp's face: name, profession, address, register number. */
	children: ReactNode;
	className?: string;
}

/**
 * The practitioner's stamp: a single teal rule with soft corners, its face set in ink (primary
 * text), its state label in teal. Outlined while the page is unclaimed, solid teal once
 * claimed and verified (the face then in the text on the accent), a dashed rule over a faint
 * hatch while a claim is checked. The state is always printed in words on the face too
 * (`StampState`), never left to the ink.
 * Styles in `styles/theme.css` (`.stamp`), so a page of stamps costs a few bytes each.
 */
export function Stamp({ ink, children, className }: StampProps) {
	return (
		<div data-ink={ink} className={cn("stamp", className)}>
			<div className="stamp-face">{children}</div>
		</div>
	);
}

/** The foot of a stamp's face: its register number, and the page's state in words. */
export function StampFoot({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<div
			className={cn(
				"stamp-foot type-caption tabular flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t px-4 py-2.5",
				className,
			)}
		>
			{children}
		</div>
	);
}

/** The page's state in words, on a stamp's foot: the stamp's teal (on a solid stamp, its face's). */
export function StampState({ children, className }: { children: ReactNode; className?: string }) {
	return <span className={cn("stamp-state", className)}>{children}</span>;
}
