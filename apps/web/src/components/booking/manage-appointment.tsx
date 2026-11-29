"use client";

import { Button, buttonClass, EmptyState, Notice, SkeletonText } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Link } from "~/i18n/navigation";
import { useTRPCClient } from "~/trpc/client";
import { bookingErrorCode, type ManagedAppointment } from "./booking-types";
import { ManagedAppointmentView } from "./managed-appointment";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The manage token from `#t=…`. Never from the query string: that one reaches server logs. */
function readToken(): string | null {
	const value = new URLSearchParams(window.location.hash.slice(1)).get("t");
	return value && TOKEN.test(value) ? value : null;
}

type Load =
	| { kind: "loading" }
	| { kind: "missing" }
	| { kind: "invalid" }
	| { kind: "error" }
	| { kind: "ready"; appointment: ManagedAppointment };

/**
 * What a patient sees from the email link: the appointment, and what they can still do online
 * (confirm a practice-typed address, move, cancel), each a POST with the token in its body.
 */
export function ManageAppointment() {
	const t = useTranslations("booking.manage");
	const client = useTRPCClient();
	const [token, setToken] = useState<string | null>(null);
	const [load, setLoad] = useState<Load>({ kind: "loading" });

	const fetchAppointment = useCallback(
		async (value: string | null) => {
			if (!value) {
				setLoad({ kind: "missing" });
				return;
			}
			setLoad({ kind: "loading" });
			try {
				const appointment = await client.booking.manage.get.mutate({ token: value });
				setLoad({ kind: "ready", appointment });
			} catch (error) {
				setLoad({ kind: bookingErrorCode(error) === "NOT_FOUND" ? "invalid" : "error" });
			}
		},
		[client],
	);

	useEffect(() => {
		const sync = () => {
			const value = readToken();
			setToken(value);
			void fetchAppointment(value);
		};
		sync();
		window.addEventListener("hashchange", sync);
		return () => window.removeEventListener("hashchange", sync);
	}, [fetchAppointment]);

	switch (load.kind) {
		case "loading":
			return <SkeletonText lines={6} label={t("loading")} />;
		case "missing":
			return (
				<EmptyState
					title={t("missingTitle")}
					description={t("missingBody")}
					action={<SearchLink label={t("searchAction")} />}
				/>
			);
		case "invalid":
			return (
				<EmptyState
					title={t("invalidTitle")}
					description={t("invalidBody")}
					action={<SearchLink label={t("searchAction")} />}
				/>
			);
		case "error":
			return (
				<Notice tone="error" title={t("errorBody")}>
					<Button intent="quiet" onPress={() => void fetchAppointment(token)}>
						{t("retry")}
					</Button>
				</Notice>
			);
		case "ready":
			return token ? (
				<ManagedAppointmentView
					token={token}
					appointment={load.appointment}
					onChanged={(appointment) => setLoad({ kind: "ready", appointment })}
				/>
			) : null;
	}
}

/** The next step when the link leads nowhere: find the practitioner again. */
function SearchLink({ label }: { label: string }) {
	return (
		<Link href="/recherche" className={buttonClass("ink", "lg")}>
			{label}
		</Link>
	);
}
