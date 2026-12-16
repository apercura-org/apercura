"use client";

import { Button } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { RoundPatient } from "./round-shared";

/** Street and town on one line; the other lines (floor, door code) are not for a map. */
const mapQuery = ({ street, communeName }: RoundPatient) =>
	[street?.split("\n")[0], communeName].filter(Boolean).join(", ");

/**
 * The address of a visit, and the two ways to take it to a map: the device's own application
 * (RFC 5870 `geo:` address, built when pressed so that it is in no link of the page), or a copy,
 * since not every device opens such an address.
 */
export function RoundAddress({ patient }: { patient: RoundPatient }) {
	const t = useTranslations("HomeRounds.page");
	const [status, setStatus] = useState<"copied" | "copyFailed" | null>(null);
	const query = mapQuery(patient);
	if (!query) {
		return <p className="text-body text-ink">{t("noAddress")}</p>;
	}
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(query);
			setStatus("copied");
		} catch {
			setStatus("copyFailed");
		}
	};
	return (
		<div className="flex flex-col gap-1">
			<address className="whitespace-pre-line text-body text-ink not-italic">
				{[patient.street, patient.communeName].filter(Boolean).join("\n")}
			</address>
			<div className="flex flex-wrap items-center gap-x-3 print:hidden">
				<Button
					intent="quiet"
					onPress={() => window.location.assign(`geo:0,0?q=${encodeURIComponent(query)}`)}
				>
					{t("map")}
				</Button>
				<Button intent="quiet" onPress={() => void copy()}>
					{t("copy")}
				</Button>
				<span role="status" className="text-meta text-ink">
					{status ? t(status) : ""}
				</span>
			</div>
		</div>
	);
}
