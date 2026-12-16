import { describe, expect, it } from "vitest";
import { childOf, DAV, multistatus, parseXml } from "./dav-xml";

describe("WebDAV answers", () => {
	it("reads the properties found, whatever the prefixes, text and CDATA", () => {
		const [resource, ...others] = multistatus(`<?xml version="1.0"?>
			<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><response>
				<href> /a%20b/ </href>
				<propstat><prop><displayname>Work &amp; <![CDATA[<home>]]></displayname></prop><status>HTTP/1.1 200 OK</status></propstat>
				<propstat><prop><getetag/></prop><status>HTTP/1.1 404 Not Found</status></propstat>
			</response></multistatus>`);
		expect(others).toEqual([]);
		expect(resource?.href).toBe("/a%20b/");
		expect(childOf(resource?.properties, `${DAV}displayname`)?.text).toBe("Work & <home>");
		expect(childOf(resource?.properties, `${DAV}getetag`)).toBeUndefined();
	});

	it.each([
		// An external entity, then entities that grow ("billion laughs").
		'<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>',
		'<!DOCTYPE a [<!ENTITY b "bb"><!ENTITY c "&b;&b;">]><a>&c;</a>',
		'<!DOCTYPE a SYSTEM "https://calendar.test/a.dtd"><a/>',
		"<a>&undeclared;</a>",
		"<a><b></a>",
		"<html><body>Sign in",
		"",
		`${"<a>".repeat(100)}${"</a>".repeat(100)}`,
	])("refuses %s", (source) => {
		expect(() => parseXml(source)).toThrow("SYNC_NOT_A_CALENDAR");
	});

	it("refuses a document that is not a WebDAV answer", () => {
		expect(() => multistatus("<a/>")).toThrow("SYNC_NOT_A_CALENDAR");
	});
});
