"use client";

import { cn, FieldDescription, FieldError, Input, Label } from "@apercura/ui";
import { type ReactNode, useId } from "react";

/*
 * The contract's fields on the controls the server draws (`.input`, `.segmented`): plain elements,
 * so the public generator ships no component runtime. The practitioner space uses the same form.
 */

interface FieldProps {
	id: string;
	label: string;
	hint?: string;
	error?: string;
	className?: string;
}

const describedBy = ({ id, hint, error }: FieldProps) =>
	[hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;

function Field({ children, ...field }: FieldProps & { children: ReactNode }) {
	const { id, label, hint, error, className = "max-w-xl" } = field;
	return (
		<div className={cn("flex flex-col gap-2", className)}>
			<Label htmlFor={id}>{label}</Label>
			{hint ? <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription> : null}
			{children}
			<FieldError id={`${id}-error`}>{error}</FieldError>
		</div>
	);
}

/** A text or a figure. No `name`: the browser could then never put what is typed in a URL. */
export function TextBox({
	value,
	onChange,
	type = "text",
	inputMode,
	maxLength,
	autoComplete = "off",
	multiline = false,
	...field
}: FieldProps & {
	value: string;
	onChange: (value: string) => void;
	type?: "text" | "date";
	inputMode?: "text" | "numeric" | "decimal";
	maxLength?: number;
	autoComplete?: string;
	multiline?: boolean;
}) {
	const shared = {
		id: field.id,
		value,
		maxLength,
		autoComplete,
		"aria-invalid": field.error ? true : undefined,
		"aria-describedby": describedBy(field),
	} as const;
	return (
		<Field {...field}>
			{multiline ? (
				<textarea
					{...shared}
					rows={4}
					className="input py-2"
					onChange={(event) => onChange(event.target.value)}
				/>
			) : (
				<Input
					{...shared}
					type={type}
					inputMode={inputMode}
					className={inputMode || type === "date" ? "tabular" : undefined}
					onChange={(event) => onChange(event.target.value)}
				/>
			)}
		</Field>
	);
}

interface Option<T extends string> {
	value: T;
	label: string;
}

/** One choice among several, in the browser's own list. */
export function SelectBox<T extends string>({
	value,
	options,
	onChange,
	...field
}: FieldProps & { value: T; options: readonly Option<T>[]; onChange: (value: T) => void }) {
	return (
		<Field {...field}>
			<select
				id={field.id}
				value={value}
				onChange={(event) => onChange(event.target.value as T)}
				aria-invalid={field.error ? true : undefined}
				aria-describedby={describedBy(field)}
				className="input"
			>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</Field>
	);
}

/** A box to tick, 44 px high with its label. */
export function Tick({
	label,
	hint,
	error,
	checked,
	onChange,
}: {
	label: string;
	hint?: string;
	error?: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex max-w-[65ch] flex-col">
			<label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-body text-ink">
				<input
					type="checkbox"
					checked={checked}
					onChange={(event) => onChange(event.target.checked)}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy({ id, label, hint, error })}
					className="mt-0.5 size-5 shrink-0 accent-stamp"
				/>
				{label}
			</label>
			{hint ? (
				<FieldDescription id={`${id}-hint`} className="ps-8">
					{hint}
				</FieldDescription>
			) : null}
			<FieldError id={`${id}-error`}>{error}</FieldError>
		</div>
	);
}

/** Fields that belong together, under their own heading. */
export function FieldGroup({
	legend,
	hint,
	children,
}: {
	legend: string;
	hint?: string;
	children: ReactNode;
}) {
	const id = useId();
	return (
		<fieldset className="flex min-w-0 flex-col gap-5" aria-describedby={hint ? id : undefined}>
			<legend className="type-subtitle mb-4 text-ink">{legend}</legend>
			{hint ? (
				<FieldDescription id={id} className="max-w-[65ch]">
					{hint}
				</FieldDescription>
			) : null}
			{children}
		</fieldset>
	);
}
