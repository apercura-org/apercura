/** Order matters: most browsers also claim to be Chrome or Safari. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
	[/\bEdgA?\//, "Edge"],
	[/\bOPR\//, "Opera"],
	[/\bSamsungBrowser\//, "Samsung Internet"],
	[/\b(?:Firefox|FxiOS)\//, "Firefox"],
	[/\b(?:Chrome|CriOS)\//, "Chrome"],
	[/\bSafari\//, "Safari"],
];
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
	[/\biPhone\b/, "iPhone"],
	[/\biPad\b/, "iPad"],
	[/\bAndroid\b/, "Android"],
	[/\bWindows\b/, "Windows"],
	[/\bMac OS X\b/, "macOS"],
	[/\bCrOS\b/, "ChromeOS"],
	[/\bLinux\b/, "Linux"],
];

const firstMatch = (list: typeof BROWSERS, value: string) =>
	list.find(([pattern]) => pattern.test(value))?.[1];

/**
 * A device's name for its owner, e.g. `Firefox, macOS`: enough to tell one's own devices apart,
 * without keeping the whole user agent. Empty when nothing is recognised.
 */
export function deviceLabel(userAgent: string | null): string {
	const value = userAgent ?? "";
	return [firstMatch(BROWSERS, value), firstMatch(SYSTEMS, value)].filter(Boolean).join(", ");
}
