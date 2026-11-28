import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "../controls";
import { AlertIcon } from "../icons";

/*
 * The parts of a field, as plain elements: server components use them for the plain GET forms
 * of public pages (no JavaScript), and the fields built on Astryx use them for the hint and the
 * error under their box. Drawn like Astryx's: the label in semibold, the hint in secondary
 * text, the error in the error ink with its mark.
 */

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
	// biome-ignore lint/a11y/noLabelWithoutControl: the caller gives `htmlFor`.
	return <label {...props} className={cn("text-meta font-semibold text-ink", className)} />;
}

export function FieldDescription({
	className,
	...props
}: {
	id?: string;
	className?: string;
	children: ReactNode;
}) {
	return <p {...props} className={cn("text-meta text-ink-muted", className)} />;
}

/**
 * Field error: ink red plus an error mark and text, never colour alone. Renders nothing
 * without a message.
 */
export function FieldError({
	className,
	children,
	...props
}: {
	id?: string;
	className?: string;
	children?: ReactNode;
	"aria-hidden"?: boolean | "true";
}) {
	if (children == null || children === "") return null;
	return (
		<p
			{...props}
			className={cn("flex items-start gap-1.5 text-meta font-semibold text-error", className)}
		>
			<AlertIcon className="mt-[0.15em] size-[1.15em] shrink-0" />
			<span>{children}</span>
		</p>
	);
}

/** A bare input drawn like Astryx's text field, for plain server-rendered forms. */
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
	return <input {...props} className={cn("input", className)} />;
}
