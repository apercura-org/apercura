import { answerTerritoryWidget } from "~/server/territories/widget";

/** A territory's frame, for its own web site (`/fr/widget/territoire/{slug}`). */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/[locale]/widget/territoire/[slug]">,
) {
	return answerTerritoryWidget(request, await params);
}
