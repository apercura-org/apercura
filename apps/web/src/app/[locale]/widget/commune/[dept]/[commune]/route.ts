import { answerTownWidget } from "~/server/town-widget-route";

/** The frame of a town, or of a city's arrondissement. */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/[locale]/widget/commune/[dept]/[commune]">,
) {
	return answerTownWidget(request, await params);
}
