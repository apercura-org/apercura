"use client";

import type { Ref } from "react";
import { TRPCReactProvider } from "~/trpc/client";
import { AltchaCheck, type AltchaHandle } from "../booking/altcha-check";

/** The proof of work with the API client it asks its challenge to, loaded once the form is used. */
export default function Proof({ ref }: { ref?: Ref<AltchaHandle> }) {
	return (
		<TRPCReactProvider>
			<AltchaCheck ref={ref} source="practitionerContact" />
		</TRPCReactProvider>
	);
}
