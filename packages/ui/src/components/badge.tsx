import type { HTMLAttributes } from "react";
import { type BadgeTone, badgeClass, cn } from "../controls";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
	tone?: BadgeTone;
}

/**
 * A badge drawn like Astryx's `Badge` (a pill in supporting type), rendered on the server: no
 * script and no stylesheet of Astryx's. `tone="stamp"` is only for verified pages and booked
 * slots; every badge carries its meaning in words, never colour alone.
 */
export function Badge({ tone, className, ...props }: BadgeProps) {
	return <span {...props} className={cn(badgeClass(tone), className)} />;
}
