"use client";

import "../astryx/styles";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import {
	type ButtonHTMLAttributes,
	type CSSProperties,
	type MouseEvent,
	type ReactNode,
	type Ref,
	useMemo,
	useRef,
} from "react";
import { AstryxIntl } from "../astryx/intl";
import { usePendingRegion } from "../astryx/pending-region";
import { textOf } from "../astryx/text";
import { useMergedRef } from "../astryx/use-merged-ref";
import { BUTTON_VARIANT, type ButtonIntent, type ButtonSize } from "../controls";

/**
 * Astryx's size for each of ours, and whether the button is Astryx's square icon-only one: its
 * visible content, the icon, then goes to Astryx's `icon`, and `aria-label` names it.
 */
function astryxSize(size: ButtonSize | undefined) {
	return {
		size: size === "lg" ? ("lg" as const) : ("md" as const),
		isIconOnly: size === "icon",
	};
}

interface SharedProps {
	/** What the button does on the page, drawn as Astryx's primary, secondary or ghost variant. */
	intent?: ButtonIntent;
	size?: ButtonSize;
	children?: ReactNode;
	className?: string;
	style?: CSSProperties;
	/** The accessible name, when the visible content is not text (an icon) or says less. */
	"aria-label"?: string;
	"aria-describedby"?: string;
	"aria-pressed"?: boolean;
	"aria-expanded"?: boolean;
	"aria-controls"?: string;
	"aria-haspopup"?: boolean | "dialog" | "menu" | "listbox";
	id?: string;
}

export interface ButtonProps
	extends SharedProps,
		Omit<
			ButtonHTMLAttributes<HTMLButtonElement>,
			keyof SharedProps | "type" | "disabled" | "onClick" | "color"
		> {
	/** Native click, composed with `onPress` (a trigger's `Pressable` hands its press here). */
	onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
	/** Called on a click, a tap, Enter or Space. */
	onPress?: () => void;
	isDisabled?: boolean;
	/**
	 * The action is running: a spinner replaces the label, the button stays focusable and in
	 * place (`aria-busy`, `aria-disabled`) and ignores presses, and `pendingLabel` is announced.
	 */
	isPending?: boolean;
	/** Announced (politely) while `isPending` is true. Required when the button can be pending. */
	pendingLabel?: string;
	type?: "button" | "submit" | "reset";
	form?: string;
	name?: string;
	value?: string;
	autoFocus?: boolean;
	ref?: Ref<HTMLButtonElement>;
}

/**
 * Astryx's `Button`, drawn by Astryx. `intent="stamp"` is its primary variant, the accent,
 * reserved for the action that moves the visitor forward (search, book, claim, confirm); `ink`
 * is its secondary variant, `quiet` its ghost, for actions inside dense rows.
 *
 * A disabled or pending button keeps its Tab stop and says why it does nothing
 * (`aria-disabled`), as Astryx does everywhere.
 */
export function Button({
	intent = "ink",
	size,
	pendingLabel,
	className,
	children,
	onPress,
	onClick,
	isDisabled,
	isPending,
	"aria-label": ariaLabel,
	ref,
	...props
}: ButtonProps) {
	const element = useRef<HTMLButtonElement>(null);
	usePendingRegion(element, isPending === true);
	const extra = useMemo(
		() => (pendingLabel ? { "@astryx.button.loading": pendingLabel } : undefined),
		[pendingLabel],
	);
	const astryx = astryxSize(size);
	return (
		<AstryxIntl extra={extra}>
			<AstryxButton
				{...props}
				ref={useMergedRef(ref, element)}
				label={ariaLabel ?? textOf(children)}
				variant={BUTTON_VARIANT[intent]}
				size={astryx.size}
				isIconOnly={astryx.isIconOnly}
				icon={astryx.isIconOnly ? children : undefined}
				isDisabled={isDisabled}
				isLoading={isPending}
				onClick={
					onPress || onClick
						? (event: MouseEvent<HTMLButtonElement>) => {
								onClick?.(event);
								onPress?.();
							}
						: undefined
				}
				className={className}
			>
				{astryx.isIconOnly ? undefined : children}
			</AstryxButton>
		</AstryxIntl>
	);
}

export interface LinkButtonProps extends SharedProps {
	href: string;
	target?: string;
	rel?: string;
	ref?: Ref<HTMLButtonElement>;
}

/**
 * A link that looks like a button (navigation, `tel:` links, external booking), Astryx's
 * `Button` with an `href`. Inside client islands only: a server page draws a link button with
 * `buttonClass` and ships no script for it.
 */
export function LinkButton({
	intent = "ink",
	size,
	className,
	children,
	"aria-label": ariaLabel,
	ref,
	...props
}: LinkButtonProps) {
	const element = useRef<HTMLButtonElement>(null);
	usePendingRegion(element, false);
	const astryx = astryxSize(size);
	return (
		<AstryxButton
			{...props}
			ref={useMergedRef(ref, element)}
			label={ariaLabel ?? textOf(children)}
			variant={BUTTON_VARIANT[intent]}
			size={astryx.size}
			isIconOnly={astryx.isIconOnly}
			icon={astryx.isIconOnly ? children : undefined}
			className={className}
		>
			{astryx.isIconOnly ? undefined : children}
		</AstryxButton>
	);
}
