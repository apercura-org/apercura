"use client";

import "../astryx/styles";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { type ReactNode, useRef, useState } from "react";
import { errorStatus, hintOf, useControlDescription } from "../astryx/aria";
import { AstryxIntl } from "../astryx/intl";
import { nativeConstraints } from "../astryx/native";
import { textOf } from "../astryx/text";
import { cn } from "../controls";
import { useFieldValidation } from "./form";

export interface CheckboxProps {
	/** The label, read as the box's name. */
	children: ReactNode;
	/** One line under the label, read with the box. */
	description?: ReactNode;
	isSelected?: boolean;
	defaultSelected?: boolean;
	onChange?: (isSelected: boolean) => void;
	isIndeterminate?: boolean;
	isRequired?: boolean;
	isDisabled?: boolean;
	isReadOnly?: boolean;
	isInvalid?: boolean;
	errorMessage?: string;
	/** Submitted as `name=on` when ticked. */
	name?: string;
	className?: string;
	id?: string;
}

/** Checkbox: Astryx's `CheckboxInput` as Astryx draws it, its error under it. */
export function Checkbox({
	children,
	description,
	isSelected,
	defaultSelected = false,
	onChange,
	isIndeterminate,
	isRequired,
	isDisabled,
	isReadOnly,
	isInvalid,
	errorMessage,
	name,
	className,
	id,
}: CheckboxProps) {
	const [own, setOwn] = useState(defaultSelected);
	const checked = isSelected ?? own;
	const input = useRef<HTMLInputElement>(null);
	const { error } = useFieldValidation({
		element: input,
		name,
		value: checked,
		isInvalid,
		errorMessage,
	});
	useControlDescription(input, error !== null);
	return (
		<div className={cn("flex flex-col", className)}>
			<AstryxIntl>
				<CheckboxInput
					ref={input}
					id={id}
					label={textOf(children)}
					description={hintOf(description)}
					value={isIndeterminate ? "indeterminate" : checked}
					onChange={(next) => {
						setOwn(next);
						onChange?.(next);
					}}
					htmlName={name}
					status={errorStatus(error)}
					{...nativeConstraints({ required: isRequired })}
					isDisabled={isDisabled}
					isReadOnly={isReadOnly}
				/>
			</AstryxIntl>
		</div>
	);
}
