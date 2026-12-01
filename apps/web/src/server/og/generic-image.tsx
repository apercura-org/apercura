import "server-only";

import { paletteHex } from "@apercura/ui/tokens";
import { cacheLife } from "next/cache";
import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/locales";
import { lockupHeightFor, OgLockup } from "~/lib/brand-image";
import type { OgImage } from "~/lib/og-files";
import { OG_FONT_FAMILY } from "./font-files";
import { ogFonts } from "./fonts";
import { compactPng } from "./png";

/**
 * The neutral print: white paper, graphite ink, hairlines and the quiet shade. No stamp: nothing
 * here is an action (the logo's dot is the only accent, as everywhere the logo appears).
 */
const {
	paper: PAPER,
	paperShade: SHADE,
	ink: INK,
	inkMuted: INK_MUTED,
	ruleSoft: RULE,
} = paletteHex;

/**
 * A generic Open Graph image (`/og/[image]`) as a palette PNG (./png): the running head, the
 * lockup, the image's title and the footer of the locale's own catalog (`OgImage`), with the faces
 * in the repository (./fonts). Cached for good: it changes only with a deploy, whose build renders
 * it again.
 */
export async function genericOgImage(image: OgImage, locale: Locale): Promise<Uint8Array> {
	"use cache";
	cacheLife("max");
	const t = await getTranslations({ locale, namespace: "OgImage" });
	const fonts = await ogFonts();
	const response = new ImageResponse(
		<div
			lang={locale}
			style={{
				width: "100%",
				height: "100%",
				display: "flex",
				flexDirection: "column",
				justifyContent: "space-between",
				background: PAPER,
				color: INK,
				fontFamily: OG_FONT_FAMILY,
			}}
		>
			<div style={{ display: "flex", flexDirection: "column", padding: "64px 80px 0" }}>
				<div
					style={{
						display: "flex",
						paddingBottom: 16,
						borderBottom: `2px solid ${RULE}`,
						fontSize: 26,
						fontWeight: 500,
						color: INK_MUTED,
						letterSpacing: 0,
					}}
				>
					{t("runningHead")}
				</div>
			</div>
			<div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "0 80px" }}>
				{/* The lockup, its wordmark at the 112 px the name was set in. */}
				<div style={{ display: "flex" }}>
					<OgLockup height={lockupHeightFor(112)} />
				</div>
				<div
					style={{
						display: "flex",
						maxWidth: 940,
						fontSize: 48,
						fontWeight: 500,
						lineHeight: 1.2,
					}}
				>
					{t(`titles.${image}`)}
				</div>
			</div>
			<div
				style={{
					display: "flex",
					padding: "28px 80px 32px",
					background: SHADE,
					borderTop: `2px solid ${RULE}`,
					fontSize: 28,
					fontWeight: 500,
					color: INK_MUTED,
				}}
			>
				{t("footer")}
			</div>
		</div>,
		{
			width: 1200,
			height: 630,
			fonts,
		},
	);
	return compactPng(response);
}
