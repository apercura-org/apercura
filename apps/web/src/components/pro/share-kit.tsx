"use client";

import { Button } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { escapeXml, QR_MARGIN, qrPath, qrSvgDocument } from "~/lib/qr";
import { CopyField } from "./copy-field";
import { QrCode } from "./qr-code";

/** Saves a blob under a file name, through a temporary link (no server round trip). */
function download(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The code drawn on a canvas, black on white, 1200 px wide: sharp enough for print. */
function pngOf(value: string): Promise<Blob | null> {
	const { d, size } = qrPath(value);
	const pixels = 1200;
	const canvas = document.createElement("canvas");
	canvas.width = pixels;
	canvas.height = pixels;
	const context = canvas.getContext("2d");
	if (!context) return Promise.resolve(null);
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, pixels, pixels);
	context.scale(pixels / size, pixels / size);
	context.fillStyle = "#000000";
	context.fill(new Path2D(d));
	return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** The page link, its QR code (SVG and PNG files) and the badge snippet, all made in the browser. */
export function ShareKit({
	url,
	badgeUrl,
	badgeAlt,
	badgeWidth,
	badgeHeight,
	fileStem,
}: {
	url: string;
	badgeUrl: string;
	badgeAlt: string;
	badgeWidth: number;
	badgeHeight: number;
	/** File names of the downloads, e.g. `apercura-dr-exemple-martin`. */
	fileStem: string;
}) {
	const t = useTranslations("Share");
	const label = t("qrLabel", { url });
	// Plain HTML, no script: a link and a static image that sets no cookie.
	const snippet = `<a href="${escapeXml(url)}"><img src="${escapeXml(badgeUrl)}" alt="${escapeXml(badgeAlt)}" width="${badgeWidth}" height="${badgeHeight}" loading="lazy" referrerpolicy="no-referrer"></a>`;
	return (
		<div className="flex flex-col gap-10">
			<section aria-labelledby="share-link" className="flex max-w-2xl flex-col gap-3">
				<h2 id="share-link" className="type-title text-ink">
					{t("linkHeading")}
				</h2>
				<p className="text-body text-ink">{t("linkLead")}</p>
				<CopyField label={t("linkLabel")} value={url} />
			</section>

			<section aria-labelledby="share-qr" className="flex flex-col gap-4">
				<h2 id="share-qr" className="type-title text-ink">
					{t("qrHeading")}
				</h2>
				<p className="max-w-[65ch] text-body text-ink">{t("qrLead")}</p>
				<div className="flex flex-col gap-5 sm:flex-row sm:items-start">
					<QrCode value={url} label={label} size={208} />
					<div className="flex flex-col gap-3">
						<Button
							intent="ink"
							onPress={() =>
								download(
									new Blob([qrSvgDocument(url, label)], { type: "image/svg+xml" }),
									`${fileStem}-qr.svg`,
								)
							}
						>
							{t("downloadSvg")}
						</Button>
						<Button
							intent="ink"
							onPress={async () => {
								const blob = await pngOf(url);
								if (blob) download(blob, `${fileStem}-qr.png`);
							}}
						>
							{t("downloadPng")}
						</Button>
						<p className="max-w-[40ch] text-meta text-ink-muted">
							{t("qrHint", { margin: QR_MARGIN })}
						</p>
					</div>
				</div>
			</section>

			<section aria-labelledby="share-badge" className="flex max-w-2xl flex-col gap-4">
				<h2 id="share-badge" className="type-title text-ink">
					{t("badgeHeading")}
				</h2>
				<p className="text-body text-ink">{t("badgeLead")}</p>
				<div className="flex flex-col gap-2">
					<p className="text-meta text-ink-muted">{t("badgePreview")}</p>
					<div className="self-start">
						{/* biome-ignore lint/performance/noImgElement: the exact image the snippet embeds. */}
						<img src={badgeUrl} alt={badgeAlt} width={badgeWidth} height={badgeHeight} />
					</div>
				</div>
				<CopyField label={t("badgeLabel")} description={t("badgeHint")} value={snippet} multiline />
			</section>
		</div>
	);
}
