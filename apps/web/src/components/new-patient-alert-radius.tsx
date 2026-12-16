"use client";

import { Radio, RadioGroup } from "@apercura/ui";

/** The distance of an alert. The server writes its choices, so the form and the page share it. */
export function NewPatientAlertRadiusField({
	label,
	description,
	options,
	...field
}: {
	label: string;
	description?: string;
	options: { value: string; label: string }[];
	/** In a plain form: the field's name and its first value. */
	name?: string;
	defaultValue?: string;
	/** In an interactive one. */
	value?: string;
	onChange?: (value: string) => void;
}) {
	return (
		<RadioGroup label={label} description={description} isRequired {...field}>
			{options.map((option) => (
				<Radio key={option.value} value={option.value}>
					{option.label}
				</Radio>
			))}
		</RadioGroup>
	);
}
