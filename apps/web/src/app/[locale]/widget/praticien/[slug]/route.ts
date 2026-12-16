import { getTranslations } from "next-intl/server";
import { LOCALE_TAGS } from "~/i18n/locales";
import { resolveLocale } from "~/lib/locale";
import { widgetCardHtml, widgetMissingHtml, widgetThemeOf } from "~/lib/widget";
import { hasDatabaseUrl } from "~/server/db";
import { readWidget, type Widget } from "~/server/widget";

const MISSING: Widget = { kind: "missing" };

/**
 * The card practitioners embed on their own site (`/fr/widget/praticien/{slug}?theme=light`). A
 * route handler rather than a page: the answer is one small document without React, the site's
 * layout or a line of JavaScript. The proxy gives it the public pages' Cache-Control and the one
 * policy that lets other sites frame it (~/lib/security-headers). It sets no cookie and counts
 * nothing: without a script no visit is told from another, and a shared cache hides them anyway.
 */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/[locale]/widget/praticien/[slug]">,
) {
	const { locale: requested, slug } = await params;
	const locale = resolveLocale(requested);
	const { search, searchParams } = new URL(request.url);
	const widget = hasDatabaseUrl() ? await readWidget(locale, slug, Date.now()) : MISSING;
	if (widget.kind === "redirect") {
		return new Response(null, { status: 308, headers: { location: widget.path + search } });
	}
	const page = { lang: LOCALE_TAGS[locale], theme: widgetThemeOf(searchParams.get("theme")) };
	if (widget.kind === "card") {
		return html(widgetCardHtml(widget.card, { ...page, title: widget.title }), 200);
	}
	const t = await getTranslations({ locale, namespace: "Widget" });
	const text = t("missing");
	return html(widgetMissingHtml(text, { ...page, title: text }), 404);
}

const html = (body: string, status: number) =>
	new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
