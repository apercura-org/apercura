import { answerTownWidget } from "~/server/town-widget-route";

/** The frame of a department, and of a city that is its own (`/fr/widget/commune/75-paris`). */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/[locale]/widget/commune/[dept]">,
) {
	const { locale, dept } = await params;
	return answerTownWidget(request, { locale, dept, commune: null });
}
