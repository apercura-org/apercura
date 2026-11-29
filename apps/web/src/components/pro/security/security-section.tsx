"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { type AuthErrorKey, authErrorKey } from "~/lib/auth-errors";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { currentReturnTo, type ReturnTo } from "~/lib/return-to";

/**
 * A section of the security settings: its heading and lead on the left from 768 px, its
 * content beside them. Whitespace alone sets it apart from the next.
 */
export function SecuritySection({
	id,
	title,
	lead,
	children,
}: {
	id: string;
	title: string;
	lead?: string;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="grid gap-6 md:grid-cols-12">
			<div className="flex flex-col gap-2 md:col-span-5">
				<h2 id={id} className="type-title text-ink">
					{title}
				</h2>
				{lead ? <p className="max-w-[60ch] text-body text-ink">{lead}</p> : null}
			</div>
			<div className="flex min-w-0 flex-col gap-5 md:col-span-7">{children}</div>
		</section>
	);
}

/** Runs an auth client call, keeping its pending state and its error's message key. */
export function useAction() {
	const [error, setError] = useState<AuthErrorKey | null>(null);
	const [pending, setPending] = useState(false);
	const run = async (action: () => Promise<{ error?: unknown } | null | undefined>) => {
		setPending(true);
		setError(null);
		try {
			const result = await action();
			if (result?.error) {
				setError(authErrorKey(result.error as { code?: string; status?: number }));
				return false;
			}
			return true;
		} catch {
			setError("generic");
			return false;
		} finally {
			setPending(false);
		}
	};
	return { error, pending, run, setError };
}

/** Where "Continue" goes once a factor is enrolled: the claim the visitor came for, else the space. */
export function useContinueTo(): ReturnTo | typeof PRO_ROUTES.home {
	const [target, setTarget] = useState<ReturnTo | null>(null);
	useEffect(() => setTarget(currentReturnTo()), []);
	return target ?? PRO_ROUTES.home;
}
