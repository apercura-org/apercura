import type { PracticeSiteTheme } from "@apercura/core/practice-site";
import { SITE_THEMES, type SiteColours } from "~/lib/practice-site-themes";

const variables = (colours: SiteColours) =>
	Object.entries(colours)
		.map(([name, value]) => `--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${value}`)
		.join(";");

/**
 * The one stylesheet of a site: two modes of one look, the type of the interface, and print. Its
 * font files sit beside it, named by `fontUrl`.
 */
export function siteStylesheet(
	theme: PracticeSiteTheme,
	fontUrl: (file: "allo-latin.woff2" | "allo-latin-ext.woff2") => string,
): string {
	const colours = SITE_THEMES[theme];
	// A header of the page's own colour has no edge: one space separates it from the content, not two.
	const plainHeader = colours.light.band === colours.light.ground;
	return `@font-face{font-family:Allo;src:url("${fontUrl("allo-latin.woff2")}") format("woff2");font-weight:400 700;font-display:swap;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:Allo;src:url("${fontUrl("allo-latin-ext.woff2")}") format("woff2");font-weight:400 700;font-display:swap;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
:root{color-scheme:light dark;${variables(colours.light)}}
@media (prefers-color-scheme:dark){:root{${variables(colours.dark)}}}
${STYLES}${plainHeader ? ".band{padding-bottom:0}\n" : ""}`;
}

const STYLES = `*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--ink);font:400 1.125rem/1.6 Allo,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:break-word}
h1,h2,h3,p,ul,dl,dd,table,address{margin:0;padding:0}
ul{list-style:none}
address{font-style:normal}
h1{font-size:clamp(2rem,1.4rem + 2.6vw,3.375rem);line-height:1.15;font-weight:600;letter-spacing:-.015em;text-wrap:balance}
h2{font-size:1.625rem;line-height:1.35;font-weight:600;text-wrap:balance}
h3{font-size:1.125rem;line-height:1.5;font-weight:600}
h4{margin:1.5rem 0 .5rem;font-size:1rem;line-height:1.5;font-weight:600}
a{color:var(--link);text-underline-offset:.2em;text-decoration-thickness:1px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid var(--link);outline-offset:3px;border-radius:.25rem}
.column{width:100%;max-width:66rem;margin-inline:auto;padding-inline:1.25rem}
.skip{position:absolute;left:1.25rem;top:-6rem;z-index:1;padding:.75rem 1rem;background:var(--ground);color:var(--ink);border-radius:.375rem}
.skip:focus{top:.75rem}
.preview{padding:.75rem 0;background:var(--ink);color:var(--ground);font-size:.9375rem}
.band{padding-block:clamp(2.5rem,6vw,5rem);background:var(--band);color:var(--band-ink)}
.band :focus-visible{outline-color:var(--band-ink)}
.band .occupation{margin-top:.75rem;font-size:1.375rem;line-height:1.4}
.band .town{color:var(--band-muted)}
.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:2rem}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:3.25rem;padding:.625rem 1.375rem;border:1px solid transparent;border-radius:.625rem;font-weight:600;line-height:1.3;text-align:center;text-decoration:none}
.button:hover{text-decoration:underline}
.button-main{background:var(--action);color:var(--on-action)}
.button-second{border-color:var(--band-edge);color:var(--band-ink)}
main{padding-block:clamp(2.5rem,6vw,4.5rem)}
main>*+*{margin-top:clamp(2.5rem,6vw,4rem)}
.notice{padding:1.25rem 1.5rem;border-radius:.75rem;background:var(--notice)}
.notice li+li,.notice ul+p{margin-top:.75rem}
.notice strong{display:block;font-weight:600}
.notice .text strong{display:inline}
.welcome{max-width:46rem;font-size:1.25rem;line-height:1.6}
.text{white-space:pre-line;max-width:65ch}
.text+.text{margin-top:1rem}
.section>h2{margin-bottom:1.25rem}
.stack>*+*{margin-top:1.75rem}
.quiet{color:var(--muted);font-size:.9375rem}
.person{display:flex;flex-wrap:wrap;gap:1.5rem;align-items:flex-start}
.person img{width:9rem;height:9rem;border-radius:.75rem;object-fit:cover}
.person div{flex:1 1 16rem}
.facts>div+div{margin-top:1rem}
.facts dt{color:var(--muted);font-size:.9375rem}
.inline a,.phone a{display:inline-flex;align-items:center;min-height:2.75rem}
table{border-collapse:collapse;width:100%;max-width:30rem}
th,td{padding:.5rem 0;border-top:1px solid var(--rule);font-weight:400;text-align:left;vertical-align:top;font-variant-numeric:tabular-nums}
tr:first-child>*{border-top:0}
th{width:45%;padding-right:1rem}
td span{display:block}
td span span{display:inline}
h3+table,h3+address,h3+p{margin-top:.5rem}
table+p{margin-top:.75rem}
.hidden{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
footer{padding-block:2rem 3rem;color:var(--muted);font-size:.9375rem}
footer .column>*+*{margin-top:.5rem}
footer ul{display:flex;flex-wrap:wrap;column-gap:1.5rem}
footer li a,.back a{display:inline-flex;align-items:center;min-height:2.75rem}
@media (min-width:56rem){.section{display:grid;grid-template-columns:15rem minmax(0,1fr);column-gap:3rem}.section>h2{margin-bottom:0}.section>h2+*{padding-top:.2rem}}
@media print{.actions,.skip,.preview,footer ul{display:none}.band{padding-block:0 1rem;background:none;color:#000}.band .town{color:#444}}
`;
