"use client";

import { formatPhoneFr } from "@apercura/core";
import { Fact, FactList } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type HandoverSheetData, SHEET_TEXTS } from "~/lib/locum-handover-schema";

/** The practice's notes as the locum reads them, and the practice once they are closed. */
export function SheetRead({ sheet }: { sheet: HandoverSheetData }) {
	const t = useTranslations("LocumHandover.sheet");
	return (
		<FactList missing={(labels) => t("missing", { labels })}>
			{[
				...SHEET_TEXTS.map((field) => (
					<Fact
						key={field}
						label={t(`fields.${field}.label`)}
						value={
							sheet[field] ? (
								<span className="whitespace-pre-line break-words">{sheet[field]}</span>
							) : null
						}
					/>
				)),
				<Fact
					key="contacts"
					label={t("contacts.heading")}
					value={
						sheet.contacts.length > 0 ? (
							<ul className="flex flex-col">
								{sheet.contacts.map(({ role, phone }) => (
									<li key={`${role}-${phone}`} className="break-words">
										{role}{" "}
										<a
											href={`tel:${phone}`}
											className="link inline-flex min-h-11 items-center tabular"
										>
											{formatPhoneFr(phone)}
										</a>
									</li>
								))}
							</ul>
						) : null
					}
				/>,
			]}
		</FactList>
	);
}
