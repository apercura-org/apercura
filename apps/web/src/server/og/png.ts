import "server-only";

import type { ImageResponse } from "next/og";

/**
 * An Open Graph image as a palette PNG: the renderer writes full RGBA (about 45 to 60 KB a card),
 * while a card's flat inks and greys hold in a palette with no visible change at about a third of
 * the weight (15 to 21 KB), which every network a link is shared on fetches faster.
 */
export async function compactPng(image: ImageResponse): Promise<Uint8Array> {
	const { default: sharp } = await import("sharp");
	const png = await sharp(Buffer.from(await image.arrayBuffer()))
		.png({ palette: true, quality: 90, effort: 10, compressionLevel: 9 })
		.toBuffer();
	return new Uint8Array(png);
}

/** A PNG as the response of an image route. */
export function pngResponse(png: Uint8Array, cacheControl?: string): Response {
	return new Response(new Uint8Array(png), {
		headers: {
			"content-type": "image/png",
			"content-length": String(png.byteLength),
			...(cacheControl ? { "cache-control": cacheControl } : {}),
			"x-content-type-options": "nosniff",
		},
	});
}
