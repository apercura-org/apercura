/** A piece of a message: its words as they were typed, and where they lead when they may. */
export interface MessagePart {
	text: string;
	href?: string;
}

const ADDRESS = /https?:\/\/[^\s<>"«»]+/g;
/** Punctuation that closes the sentence, not the address. */
const TRAILING = /[.,;:!?)\]}'’…]+$/;

/** Whether an address opens a page of this very instance: no other host, no disguise, no API. */
function isOwnPage(address: string, origin: string): boolean {
	if (!URL.canParse(address)) return false;
	const url = new URL(address);
	return (
		url.origin === origin &&
		url.username === "" &&
		url.password === "" &&
		!url.pathname.startsWith("/api/")
	);
}

/**
 * A message cut where it names a page of this instance, the only addresses made into links: any
 * other stays text, for the reader to judge. Joined again, the parts are the message.
 */
export function messageParts(message: string, origin: string): MessagePart[] {
	const parts: MessagePart[] = [];
	let end = 0;
	for (const match of message.matchAll(ADDRESS)) {
		const address = match[0].replace(TRAILING, "");
		if (!isOwnPage(address, origin)) continue;
		if (match.index > end) parts.push({ text: message.slice(end, match.index) });
		parts.push({ text: address, href: address });
		end = match.index + address.length;
	}
	if (end < message.length) parts.push({ text: message.slice(end) });
	return parts;
}
