import type { ReactNode } from "react";
import { ClientIsland } from "~/components/client-island";
import { PageFrame } from "~/components/page-frame";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import type { Locale } from "~/i18n/routing";
import type { ProRoute } from "~/lib/pro-routes";
import { TRPCReactProvider } from "~/trpc/client";

interface AuthFrameProps {
	locale: Locale;
	/** Current page (for the language switch). */
	pathname: ProRoute;
	title: string;
	lead?: string;
	/** What the page's client components read (`PRO_MESSAGES`), never the whole catalogue. */
	messages: readonly string[];
	children: ReactNode;
}

/** Sign-in, sign-up and confirmation pages: the title and its lead, then the form, on the page frame. */
export async function AuthFrame({
	locale,
	pathname,
	title,
	lead,
	messages,
	children,
}: AuthFrameProps) {
	// The forms call the API: the page gets the API client and the messages its forms read.
	return (
		<ClientIsland locale={locale} namespaces={messages}>
			<TRPCReactProvider>
				<SiteHeader locale={locale} href={pathname} />
				<main id="main" tabIndex={-1} className="flex-1 outline-none">
					<PageFrame title={title} lead={lead}>
						{children}
					</PageFrame>
				</main>
				<SiteFooter locale={locale} />
			</TRPCReactProvider>
		</ClientIsland>
	);
}

/** Two columns from 768 px: a short explanation on the left, the form on the right. */
export function AuthColumns({ aside, children }: { aside: ReactNode; children: ReactNode }) {
	return (
		<div className="grid gap-10 md:grid-cols-12">
			<div className="flex max-w-[65ch] flex-col gap-3 text-body text-ink md:col-span-5">
				{aside}
			</div>
			<div className="flex max-w-xl flex-col gap-6 md:col-span-7">{children}</div>
		</div>
	);
}
