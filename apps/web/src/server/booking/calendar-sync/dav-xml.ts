import sax from "sax";
import { CalendarSyncError } from "./errors";

/** An element of a WebDAV answer, named `{namespace}name`. */
export interface XmlElement {
	name: string;
	attributes: Record<string, string>;
	children: XmlElement[];
	text: string;
}

/** Deeper than any WebDAV answer. */
const MAX_DEPTH = 64;

/**
 * Parses a WebDAV answer. The parser only knows the named characters of XML and HTML and opens
 * nothing else, and a document type declaration (where entities are defined) refuses the document.
 */
export function parseXml(source: string): XmlElement {
	const root: XmlElement = { name: "", attributes: {}, children: [], text: "" };
	const path = [root];
	const refuse = () => {
		throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	};
	const parser = sax.parser(true, { xmlns: true });
	parser.onerror = refuse;
	parser.ondoctype = refuse;
	parser.onopentag = (tag) => {
		if (path.length > MAX_DEPTH) refuse();
		const { uri, local, attributes } = tag as sax.QualifiedTag;
		const element: XmlElement = {
			name: `{${uri}}${local}`,
			attributes: Object.fromEntries(
				Object.values(attributes).map((attribute) => [attribute.local, attribute.value]),
			),
			children: [],
			text: "",
		};
		path.at(-1)?.children.push(element);
		path.push(element);
	};
	parser.onclosetag = () => {
		path.pop();
	};
	const onText = (text: string) => {
		const element = path.at(-1);
		if (element) element.text += text;
	};
	parser.ontext = onText;
	parser.oncdata = onText;
	parser.write(source.replace(/^\uFEFF/, "")).close();
	return root.children[0] ?? refuse();
}

export const DAV = "{DAV:}";
export const CALDAV = "{urn:ietf:params:xml:ns:caldav}";

/** Every element of that name directly under `parent`. */
export function childrenOf(parent: XmlElement | undefined, name: string): XmlElement[] {
	return parent?.children.filter((child) => child.name === name) ?? [];
}

export function childOf(parent: XmlElement | undefined, name: string): XmlElement | undefined {
	return parent?.children.find((child) => child.name === name);
}

/** The address an element holds in its `href`. */
export function hrefOf(parent: XmlElement | undefined): string | undefined {
	return childOf(parent, `${DAV}href`)?.text.trim() || undefined;
}

export interface DavResource {
	href: string;
	/** The properties the server has (those it answered 200 for). */
	properties: XmlElement;
}

/** The resources of a `207 Multi-Status` answer. */
export function multistatus(source: string): DavResource[] {
	const root = parseXml(source);
	if (root.name !== `${DAV}multistatus`) throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	return childrenOf(root, `${DAV}response`).flatMap((response) => {
		const href = hrefOf(response);
		if (!href) return [];
		const found = childrenOf(response, `${DAV}propstat`).filter((part) =>
			/ 2\d\d( |$)/.test(childOf(part, `${DAV}status`)?.text.trim() ?? " 200"),
		);
		const children = found.flatMap((part) => childOf(part, `${DAV}prop`)?.children ?? []);
		return [{ href, properties: { name: `${DAV}prop`, attributes: {}, children, text: "" } }];
	});
}
