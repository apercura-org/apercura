import "server-only";

import { getTranslations } from "next-intl/server";
import { LOCALE_TAGS } from "~/i18n/locales";
import { resolveLocale } from "~/lib/locale";
import { townWidgetHtml } from "~/lib/town-widget";
import { widgetMissingHtml, widgetResponse, widgetThemeOf } from "~/lib/widget";
import { hasDatabaseUrl } from "./db";
import { dutyNowOf } from "./duty-clock";
import { readTownWidget, type TownWidgetAnswer } from "./town-widget";

const MISSING: TownWidgetAnswer = { kind: "missing" };

/**
 * The answer of a town's frame (`/fr/widget/commune/{department}/{town}?theme=light`), as a
 * practitioner's card answers: one small document without a script or a cookie, framed by any
 * site, under the Cache-Control the proxy gives it (a minute where it says who is on duty).
 */
export async function answerTownWidget(
	request: Request,
	params: { locale: string; dept: string; commune: string | null },
): Promise<Response> {
	const locale = resolveLocale(params.locale);
	const { search, searchParams } = new URL(request.url);
	const answer = hasDatabaseUrl()
		? await readTownWidget(locale, params.dept, params.commune, dutyNowOf(request.headers))
		: MISSING;
	if (answer.kind === "redirect") {
		return new Response(null, { status: 308, headers: { location: answer.path + search } });
	}
	const page = { lang: LOCALE_TAGS[locale], theme: widgetThemeOf(searchParams.get("theme")) };
	if (answer.kind === "town") {
		const { widget } = answer;
		return widgetResponse(townWidgetHtml(widget, { ...page, title: widget.title }), 200);
	}
	const t = await getTranslations({ locale, namespace: "Widget" });
	const text = t("missing");
	return widgetResponse(widgetMissingHtml(text, { ...page, title: text }), 404);
}
