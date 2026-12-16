import { describe, expect, it } from "vitest";
import { html, paragraphs, trustedHtml } from "./html";

describe("html", () => {
	it("escapes every value, in a text as in an attribute", () => {
		const hostile = `"><script>alert('1')</script>&amp;`;
		const escaped = "&quot;&gt;&lt;script&gt;alert(&#39;1&#39;)&lt;/script&gt;&amp;amp;";
		expect(html`<p title="${hostile}">${hostile}</p>`.text).toBe(
			`<p title="${escaped}">${escaped}</p>`,
		);
	});

	it("prints its own markup, lists included, and nothing for what is absent", () => {
		const items = ["a", "<b>"].map((item) => html`<li>${item}</li>`);
		expect(html`<ul>${items}</ul>${null}${undefined}${false}${0}`.text).toBe(
			"<ul><li>a</li><li>&lt;b&gt;</li></ul>0",
		);
		expect(html`${trustedHtml("<hr>")}`.text).toBe("<hr>");
	});

	it("keeps the paragraphs of a plain text", () => {
		expect(paragraphs("Un.\nDeux.\n\nTrois <3").map(String)).toEqual([
			'<p class="text">Un.\nDeux.</p>',
			'<p class="text">Trois &lt;3</p>',
		]);
	});
});
