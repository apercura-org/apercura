import type { ReactNode } from "react";
import { ALL_MODULES_PARAM } from "~/lib/public-modules";

// The copies of the pages that link to the tools of a module (~/lib/public-modules): as static as
// the pages they copy, and only ever served by the proxy, at the pages' own addresses.
export const ensureStatic = "navigation";

export function generateStaticParams() {
	return [{ modules: ALL_MODULES_PARAM }];
}

export default function ModulesLayout({ children }: { children: ReactNode }) {
	return children;
}
