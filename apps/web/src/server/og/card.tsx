import "server-only";

import { paletteHex } from "@apercura/ui/tokens";
import { ImageResponse } from "next/og";
import { lockupHeightFor, OgLockup } from "~/lib/brand-image";
import { OG_FONT_FAMILY } from "./font-files";
import { ogFonts } from "./fonts";
import { compactPng } from "./png";

/**
 * The card of one page (a practitioner's, an establishment's) as its Open Graph image, 1200 × 630:
 * its name, its kind and its place under the running head and the Apercura lockup, its identifier
 * in the folio, the photo only when the owner published one on the page. Printed in the language
 * of the page that shares it.
 *
 * Colours: graphite ink (`ink`, about 15:1) and the muted ink (`inkMuted`, ≥ 4.5:1) on white
 * paper and its shade, the site's own pairs.
 */

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

const {
	paper: PAPER,
	paperShade: SHADE,
	ink: INK,
	inkMuted: INK_MUTED,
	ruleSoft: RULE,
} = paletteHex;

/** What a card prints, every text already in the page's language. */
export type CardPrint = {
	/** The language of the texts (BCP 47). */
	lang: string;
	runningHead: string;
	name: string;
	/** The profession, specialty or kind of establishment. */
	occupation: string;
	place: string | null;
	footer: string;
	/** The identifier, as the folio prints it ("RPPS 10101010101", "FINESS 750000001"). */
	folio: string;
	/** A PNG data URL of the owner's photo, or null. */
	photo: string | null;
};

/** Long names get a smaller size so they hold on two lines. */
export function nameSize(name: string, withPhoto: boolean): number {
	const room = withPhoto ? 22 : 28;
	if (name.length <= room) return 84;
	if (name.length <= room * 1.4) return 68;
	return 56;
}

/** The PNG of a card, as a palette PNG (./png). */
export async function renderCard(card: CardPrint): Promise<Uint8Array> {
	const fonts = await ogFonts();
	const response = new ImageResponse(
		<div
			lang={card.lang}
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
			<div style={{ display: "flex", padding: "56px 80px 0" }}>
				<div
					style={{
						display: "flex",
						flexGrow: 1,
						justifyContent: "space-between",
						alignItems: "center",
						paddingBottom: 16,
						borderBottom: `2px solid ${RULE}`,
						fontSize: 26,
						fontWeight: 500,
						color: INK_MUTED,
						letterSpacing: 0,
					}}
				>
					<div style={{ display: "flex" }}>{card.runningHead}</div>
					<OgLockup height={lockupHeightFor(34)} />
				</div>
			</div>
			<div style={{ display: "flex", alignItems: "center", gap: 48, padding: "0 80px" }}>
				{card.photo ? (
					// biome-ignore lint/performance/noImgElement: rendered to a PNG by next/og, not a page.
					<img
						src={card.photo}
						alt=""
						width={240}
						height={240}
						style={{ width: 240, height: 240, borderRadius: 8, border: `2px solid ${RULE}` }}
					/>
				) : null}
				<div style={{ display: "flex", flexDirection: "column", gap: 20, flexShrink: 1 }}>
					<div
						style={{
							display: "flex",
							fontSize: nameSize(card.name, card.photo !== null),
							fontWeight: 600,
							letterSpacing: -2,
							lineHeight: 1.05,
						}}
					>
						{card.name}
					</div>
					<div style={{ display: "flex", fontSize: 44, fontWeight: 500, lineHeight: 1.2 }}>
						{card.occupation}
					</div>
					{card.place ? (
						<div style={{ display: "flex", fontSize: 38, fontWeight: 500, color: INK_MUTED }}>
							{card.place}
						</div>
					) : null}
				</div>
			</div>
			<div
				style={{
					display: "flex",
					justifyContent: "space-between",
					padding: "28px 80px 32px",
					background: SHADE,
					borderTop: `2px solid ${RULE}`,
					fontSize: 28,
					fontWeight: 500,
					color: INK_MUTED,
				}}
			>
				<div style={{ display: "flex" }}>{card.footer}</div>
				<div style={{ display: "flex" }}>{card.folio}</div>
			</div>
		</div>,
		{ width: OG_WIDTH, height: OG_HEIGHT, fonts },
	);
	return compactPng(response);
}
