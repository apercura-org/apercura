import type { ReactNode } from "react";
import { ALL_TOOLS_PARAM } from "~/lib/public-modules";

// The copies of the pages that speak of a module (~/lib/public-modules): as static as the pages
// they copy, and only ever served by the proxy, at the pages' own addresses. The copy built here is
// the one of the pages with tools; a page that speaks of other modules names its own.
export const ensureStatic = "navigation";

export function generateStaticParams() {
	return [{ modules: ALL_TOOLS_PARAM }];
}

export default function ModulesLayout({ children }: { children: ReactNode }) {
	return children;
}
