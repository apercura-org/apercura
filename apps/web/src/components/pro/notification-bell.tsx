"use client";

import { BellIcon } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";

/** The count is asked again this often while the page is in front, never more. */
const REFRESH_MS = 60_000;
const SHOWN_UP_TO = 99;

/** The way to the notifications, with how many are unread. The server counts the first time. */
export function NotificationBell({ unread, current }: { unread: number; current: boolean }) {
	const t = useTranslations("Notifications.bell");
	const trpc = useTRPC();
	const { data: count } = useQuery(
		trpc.notifications.unread.queryOptions(undefined, {
			initialData: unread,
			staleTime: REFRESH_MS,
			refetchInterval: REFRESH_MS,
		}),
	);
	return (
		<Link
			href={PRO_ROUTES.notifications}
			aria-label={t("unread", { count })}
			aria-current={current ? "page" : undefined}
			className="relative ms-auto inline-flex min-h-11 min-w-11 items-center justify-center rounded-field text-ink"
		>
			<BellIcon />
			{count > 0 ? (
				<span
					aria-hidden="true"
					className="absolute end-0 top-0.5 min-w-5 rounded-full bg-ink px-1 text-center font-semibold text-folio text-paper leading-5 tabular"
				>
					{count > SHOWN_UP_TO ? `${SHOWN_UP_TO}+` : count}
				</span>
			) : null}
		</Link>
	);
}
