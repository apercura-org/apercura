import { describe, expect, it } from "vitest";
import { allowedPushEndpoint, extraPushHosts, isPushHostPattern } from "./push-endpoint";

describe("push endpoints", () => {
	it.each([
		"https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
		"https://fcm.googleapis.com/fcm/send/abc:def",
		"https://web.push.apple.com/QGuQyavXutnMH",
		"https://api.push.apple.com/3/device/abc",
		"https://wns2-par02p.notify.windows.com/w/?token=BQYAAA",
		"https://FCM.googleapis.com:443/fcm/send/abc",
	])("accepts a push service: %s", (endpoint) => {
		expect(allowedPushEndpoint(endpoint, [])).toBeInstanceOf(URL);
	});

	it.each([
		["another host", "https://push.example.org/send/1"],
		["a host that ends like one", "https://evilfcm.googleapis.com/fcm/send/1"],
		["a host that starts like one", "https://fcm.googleapis.com.example.org/fcm/send/1"],
		["the bare suffix of a wildcard", "https://notify.windows.com/w/1"],
		["a suffix without its dot", "https://evilpush.apple.com/1"],
		["http", "http://fcm.googleapis.com/fcm/send/1"],
		["another scheme", "file:///etc/passwd"],
		["another port", "https://fcm.googleapis.com:8443/fcm/send/1"],
		["credentials", "https://user:secret@fcm.googleapis.com/fcm/send/1"],
		["a user name", "https://fcm.googleapis.com@example.org/fcm/send/1"],
		["an IPv4 address", "https://127.0.0.1/fcm/send/1"],
		["an IPv4 address in another form", "https://2130706433/fcm/send/1"],
		["an IPv6 address", "https://[::1]/fcm/send/1"],
		["the cloud metadata address", "https://169.254.169.254/latest/meta-data"],
		["localhost", "https://localhost/fcm/send/1"],
		["a trailing dot", "https://fcm.googleapis.com./fcm/send/1"],
		["no URL", "fcm.googleapis.com"],
		["a very long one", `https://fcm.googleapis.com/${"a".repeat(2_100)}`],
	])("refuses %s", (_, endpoint) => {
		expect(allowedPushEndpoint(endpoint, [])).toBeNull();
	});

	it("accepts the hosts a setting adds, and refuses the same attacks on them", () => {
		const extra = extraPushHosts(" Push.Example.org , *.relay.example.org,, 10.0.0.1, localhost ");
		expect(extra).toEqual(["push.example.org", "*.relay.example.org"]);
		expect(allowedPushEndpoint("https://push.example.org/1", extra)).not.toBeNull();
		expect(allowedPushEndpoint("https://eu.relay.example.org/1", extra)).not.toBeNull();
		expect(allowedPushEndpoint("https://relay.example.org/1", extra)).toBeNull();
		expect(allowedPushEndpoint("https://push.example.org:8443/1", extra)).toBeNull();
	});

	it("rejects patterns that would open the list", () => {
		for (const pattern of ["*", "*.", "*.com", "a*.example.org", "https://example.org", "::1"]) {
			expect(isPushHostPattern(pattern), pattern).toBe(false);
		}
	});
});
