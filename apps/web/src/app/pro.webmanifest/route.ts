import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { toLocale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { PAPER_COLOR, THEME_COLOR } from "~/lib/seo";
import { notificationsOffered } from "~/server/notifications/config";

/**
 * `/pro.webmanifest?locale=fr`: the manifest of the notifications page only. An iPhone or iPad
 * shows a site's notifications once it is on the Home Screen as an app of its own
 * (`display: "standalone"`), which the site's manifest (`display: "browser"`) does not ask for:
 * the public pages keep opening in the browser.
 */
export async function GET(request: Request) {
	await connection();
	const locale = toLocale(new URL(request.url).searchParams.get("locale"));
	if (!notificationsOffered(locale)) notFound();
	const t = await getTranslations({ locale, namespace: "auth.email" });
	return Response.json(
		{
			name: `${t("wordmark")}, ${t("runningHead")}`,
			short_name: t("wordmark"),
			lang: locale,
			start_url: localePath(locale, "/pro/notifications"),
			scope: `${localePath(locale, "/")}/pro/`,
			display: "standalone",
			background_color: PAPER_COLOR,
			theme_color: THEME_COLOR,
			icons: [
				{ src: "/icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
				{ src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
			],
		},
		{
			headers: {
				"Content-Type": "application/manifest+json",
				"Cache-Control": "public, max-age=3600",
				"X-Robots-Tag": "noindex",
			},
		},
	);
}
