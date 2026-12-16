"use client";

import { TextField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

const EMPTY = { email: "", phone: "", page: "" };

const FIELD_OF = { INVALID_EMAIL: "email", INVALID_PHONE: "phone", INVALID_PAGE: "page" } as const;
type FieldCode = keyof typeof FIELD_OF;

/** The server's refusal of one field, for the form to print under it; null when it is another. */
export function fieldError(
	code: string | undefined,
	sentence: (code: FieldCode) => string,
): Record<string, string> | null {
	if (code === undefined || !Object.hasOwn(FIELD_OF, code)) return null;
	return { [FIELD_OF[code as FieldCode]]: sentence(code as FieldCode) };
}

/** An objection's three fields, at least one filled: the public form's and the administrator's. */
export function useOptoutFields() {
	const [fields, setFields] = useState(EMPTY);
	const value = (text: string) => text.trim() || null;
	return {
		fields,
		set: (name: keyof typeof EMPTY, text: string) =>
			setFields((previous) => ({ ...previous, [name]: text })),
		clear: () => setFields(EMPTY),
		values: {
			email: value(fields.email),
			phone: value(fields.phone),
			page: value(fields.page),
		},
	};
}

export function OptoutFields({ state }: { state: ReturnType<typeof useOptoutFields> }) {
	const t = useTranslations("ProApi.optoutFields");
	const bind = (name: keyof typeof EMPTY) => ({
		name,
		value: state.fields[name],
		onChange: (text: string) => state.set(name, text),
	});
	return (
		<>
			<TextField
				{...bind("email")}
				label={t("email")}
				type="email"
				autoComplete="email"
				maxLength={254}
			/>
			<TextField
				{...bind("phone")}
				label={t("phone")}
				description={t("phoneHint")}
				type="tel"
				autoComplete="tel"
				maxLength={32}
			/>
			<TextField
				{...bind("page")}
				label={t("page")}
				description={t("pageHint")}
				autoComplete="off"
				maxLength={300}
			/>
		</>
	);
}
