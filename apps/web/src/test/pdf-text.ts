/**
 * The text of a PDF written by `~/server/pdf`, one line per line of text drawn, in reading order:
 * what a reader's copy would give, for tests. It relies on that module's choices (uncompressed
 * streams, fonts embedded by pdfkit with a ToUnicode map) and reads no other PDF.
 */
export function pdfText(file: Uint8Array): string {
	const source = Buffer.from(file).toString("latin1");
	const objects = new Map<string, string>();
	for (const [, id, body] of source.matchAll(/(?:^|\n)(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
		if (id && body) objects.set(id, body);
	}

	/** Glyph codes of each font resource (`F1`…) as text. */
	const fonts = new Map<string, string[]>();
	for (const [, name, id] of source.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
		const map = /\/ToUnicode (\d+) 0 R/.exec(objects.get(id ?? "") ?? "")?.[1];
		const glyphs: string[] = [];
		const ranges = /<([0-9a-f]+)> <[0-9a-f]+> \[([^\]]*)\]/gi;
		for (const [, first, codes] of (objects.get(map ?? "") ?? "").matchAll(ranges)) {
			const start = Number.parseInt(first ?? "0", 16);
			for (const [index, [, hex]] of [...(codes ?? "").matchAll(/<([0-9a-f ]+)>/gi)].entries()) {
				glyphs[start + index] = Buffer.from((hex ?? "").replaceAll(" ", ""), "hex")
					.swap16()
					.toString("utf16le");
			}
		}
		if (name) fonts.set(name, glyphs);
	}

	const pages = [...objects.values()].filter((body) => /\/Type \/Page\n/.test(body));
	const lines = pages.flatMap((page) => {
		const contents = objects.get(/\/Contents (\d+) 0 R/.exec(page)?.[1] ?? "") ?? "";
		return [...contents.matchAll(/BT\n([\s\S]*?)\nET/g)].map(([, block]) => {
			const glyphs = fonts.get(/\/(F\d+) /.exec(block ?? "")?.[1] ?? "") ?? [];
			return [...(block ?? "").matchAll(/<([0-9a-f]+)>/gi)]
				.flatMap(([, hex]) => (hex ?? "").match(/.{4}/g) ?? [])
				.map((code) => glyphs[Number.parseInt(code, 16)] ?? "�")
				.join("")
				.trimEnd();
		});
	});
	return lines.join("\n");
}
