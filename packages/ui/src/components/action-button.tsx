"use client";

import "../astryx/styles";
import { Button as AstryxButton, type ButtonProps } from "@astryxdesign/core/Button";
import { useRef } from "react";
import { AstryxIntl } from "../astryx/intl";
import { usePendingRegion } from "../astryx/pending-region";
import { useMergedRef } from "../astryx/use-merged-ref";

export type ActionButtonProps = ButtonProps;

/**
 * Astryx's button, as it comes: `primary` (the accent, the visitor's next step, one per view),
 * `secondary` or `ghost`. With `href` it is a link drawn as a button (a `tel:` link, a page),
 * through the link component the page provides (`LinkProvider`). The pages Astryx draws natively
 * use it; `Button` keeps the booklet's recipe for the pages not moved yet (DESIGN.md, Status).
 * Its live region speaks only while it is pending, as every button's (`usePendingRegion`).
 */
export function ActionButton({ ref, isLoading, ...props }: ActionButtonProps) {
	const element = useRef<HTMLButtonElement>(null);
	usePendingRegion(element, isLoading === true);
	return (
		<AstryxIntl>
			<AstryxButton {...props} isLoading={isLoading} ref={useMergedRef(ref, element)} />
		</AstryxIntl>
	);
}
