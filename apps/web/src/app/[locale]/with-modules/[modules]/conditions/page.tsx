import { ALL_MODULES_PARAM } from "~/lib/public-modules";

export { default, generateMetadata } from "~/app/[locale]/conditions/page";

// Instead of the layout's: this page speaks of every module.
export function generateStaticParams() {
	return [{ modules: ALL_MODULES_PARAM }];
}
