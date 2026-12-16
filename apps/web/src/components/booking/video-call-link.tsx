"use client";

import { buttonClass } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";

/**
 * The way to an appointment held by video. A plain link, loaded as a new document: the browser's
 * permission for the camera belongs to the page that opens, not to the one it is opened from.
 */
export function VideoCallLink({ token, opensAt }: { token: string; opensAt: string }) {
	const t = useTranslations("Teleconsultation.manage");
	const locale = useLocale() as Locale;
	return (
		<section aria-labelledby="video-call" className="flex flex-col gap-3">
			<h2 id="video-call" className="type-title text-ink">
				{t("title")}
			</h2>
			<p className="max-w-[60ch] text-body text-ink">{t("body", { opensAt })}</p>
			<div>
				<a
					href={`${getPathname({ href: "/rdv/teleconsultation", locale })}#t=${token}`}
					className={buttonClass("ink", "lg")}
				>
					{t("open")}
				</a>
			</div>
		</section>
	);
}
