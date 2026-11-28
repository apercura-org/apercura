"use client";

import "../astryx/styles";
import { TextInput as AstryxTextInput } from "@astryxdesign/core/TextInput";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { errorStatus, hintOf, useControlDescription } from "../astryx/aria";
import { AstryxIntl } from "../astryx/intl";
import { nativeConstraints } from "../astryx/native";
import { textOf } from "../astryx/text";
import { cn } from "../controls";
import { SearchIcon } from "../icons";
import { useFieldValidation } from "./form";

export interface SearchFieldProps {
	label: ReactNode;
	description?: ReactNode;
	errorMessage?: string;
	placeholder?: string;
	/** Accessible label of the clear button. */
	clearLabel: string;
	name?: string;
	value?: string;
	defaultValue?: string;
	onChange?: (value: string) => void;
	/** Enter in the field. */
	onSubmit?: (value: string) => void;
	isRequired?: boolean;
	isInvalid?: boolean;
	isDisabled?: boolean;
	className?: string;
	id?: string;
}

/** Search input: Astryx's `TextInput` with a leading search mark and a clear button once filled. */
export function SearchField({
	label,
	description,
	errorMessage,
	placeholder,
	clearLabel,
	name,
	value: valueProp,
	defaultValue,
	onChange,
	onSubmit,
	isRequired,
	isInvalid,
	isDisabled,
	className,
	id,
}: SearchFieldProps) {
	const [own, setOwn] = useState(defaultValue ?? "");
	const value = valueProp ?? own;
	const input = useRef<HTMLInputElement>(null);
	const { error } = useFieldValidation({ element: input, name, value, isInvalid, errorMessage });
	useControlDescription(input, error !== null);
	const extra = useMemo(() => ({ "@astryx.textInput.clearLabel": clearLabel }), [clearLabel]);
	return (
		<div className={cn("flex flex-col", className)}>
			<AstryxIntl extra={extra}>
				<AstryxTextInput
					ref={input}
					id={id}
					type="search"
					enterKeyHint="search"
					label={textOf(label)}
					description={hintOf(description)}
					status={errorStatus(error)}
					value={value}
					onChange={(next) => {
						setOwn(next);
						onChange?.(next);
					}}
					onEnter={onSubmit ? () => onSubmit(value) : undefined}
					hasClear
					startIcon={<SearchIcon className="size-5 shrink-0 text-ink-muted" />}
					htmlName={name}
					{...nativeConstraints({ required: isRequired })}
					isDisabled={isDisabled}
					placeholder={placeholder}
				/>
			</AstryxIntl>
		</div>
	);
}
