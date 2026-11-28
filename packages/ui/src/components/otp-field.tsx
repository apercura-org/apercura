"use client";

import "../astryx/styles";
import { Field } from "@astryxdesign/core/Field";
import { type ReactNode, useId, useRef, useState } from "react";
import { describedBy } from "../astryx/aria";
import { AstryxIntl } from "../astryx/intl";
import { textOf } from "../astryx/text";
import { cn } from "../controls";
import { FieldDescription, FieldError } from "./field-parts";
import { useFieldValidation } from "./form";

export interface OtpFieldProps {
	label: ReactNode;
	description?: ReactNode;
	errorMessage?: string;
	/** Number of digits in the code. */
	length?: number;
	name?: string;
	value?: string;
	defaultValue?: string;
	onChange?: (value: string) => void;
	isRequired?: boolean;
	isInvalid?: boolean;
	isDisabled?: boolean;
	autoFocus?: boolean;
	className?: string;
	id?: string;
}

/**
 * One-time code field, on Astryx's field (label, hint and error wiring). Astryx has no code
 * field: a single real input (so paste, SMS/email autofill and screen readers work) drawn over
 * a comb of printed boxes, one per digit.
 */
export function OtpField({
	label,
	description,
	errorMessage,
	length = 6,
	name,
	value: valueProp,
	defaultValue,
	onChange,
	isRequired,
	isInvalid,
	isDisabled,
	autoFocus,
	className,
	id: idProp,
}: OtpFieldProps) {
	const [own, setOwn] = useState(defaultValue ?? "");
	const value = valueProp ?? own;
	const digits = Array.from({ length }, (_, index) => value[index] ?? "");
	const ownId = useId();
	const id = idProp ?? ownId;
	const hintId = useId();
	const errorId = useId();
	const input = useRef<HTMLInputElement>(null);
	const { error } = useFieldValidation({ element: input, name, value, isInvalid, errorMessage });
	return (
		<div className={cn("flex flex-col gap-1.5", className)}>
			<AstryxIntl>
				<Field label={textOf(label)} inputID={id} isDisabled={isDisabled}>
					<div className="group/otp relative w-fit">
						<div aria-hidden="true" className="flex gap-2">
							{digits.map((digit, index) => (
								<span
									// biome-ignore lint/suspicious/noArrayIndexKey: positions are the identity of comb boxes
									key={index}
									className={cn(
										"flex h-14 w-12 items-center justify-center rounded-field border bg-paper font-body text-title font-semibold text-ink tabular",
										error !== null
											? "border-error"
											: "border-field-edge group-has-[input:focus-visible]/otp:border-stamp",
										index === Math.min(value.length, length - 1) &&
											"group-has-[input:focus-visible]/otp:outline-3 group-has-[input:focus-visible]/otp:outline-offset-2 group-has-[input:focus-visible]/otp:outline-(--focus-ring) group-has-[input:focus-visible]/otp:outline-solid",
									)}
								>
									{digit}
								</span>
							))}
						</div>
						<input
							ref={input}
							id={id}
							name={name}
							value={value}
							onChange={(event) => {
								const cleaned = event.target.value.replace(/\D/g, "").slice(0, length);
								setOwn(cleaned);
								onChange?.(cleaned);
							}}
							inputMode="numeric"
							autoComplete="one-time-code"
							pattern={`\\d{${length}}`}
							maxLength={length}
							required={isRequired}
							disabled={isDisabled}
							// biome-ignore lint/a11y/noAutofocus: the code step's own field.
							autoFocus={autoFocus}
							aria-invalid={error !== null || undefined}
							aria-describedby={describedBy(description != null && hintId, error && errorId)}
							className="absolute inset-0 h-full w-full cursor-text bg-transparent p-0 text-transparent caret-transparent outline-none selection:bg-transparent"
						/>
					</div>
				</Field>
			</AstryxIntl>
			{description != null ? <FieldDescription id={hintId}>{description}</FieldDescription> : null}
			<FieldError id={errorId}>{error}</FieldError>
		</div>
	);
}
