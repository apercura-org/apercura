import { GUIDE_MODULES } from "~/lib/guides/modules";
import { modulesParam } from "~/lib/public-modules";

export { default, generateMetadata } from "~/app/[locale]/guides/page";

// Instead of the layout's: this page speaks of the modules that have a guide.
export function generateStaticParams() {
	return [{ modules: modulesParam(Object.values(GUIDE_MODULES)) }];
}
