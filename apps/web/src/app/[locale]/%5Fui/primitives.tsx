"use client";

import { UIProvider } from "@apercura/ui";
import { useLocale } from "next-intl";
import { LOCALE_TAGS } from "~/i18n/locales";
import { GalleryControls } from "./controls";
import { GalleryData } from "./data";
import { GalleryOverlays } from "./overlays";

/** Every Astryx control the app wraps, in every state, with fictitious content. */
export function GalleryPrimitives() {
	const locale = useLocale();
	return (
		<UIProvider locale={LOCALE_TAGS[locale]}>
			<div className="flex flex-col gap-14">
				<GalleryControls />
				<GalleryOverlays />
				<GalleryData />
			</div>
		</UIProvider>
	);
}
