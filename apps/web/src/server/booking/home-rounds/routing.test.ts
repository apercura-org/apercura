import { describe, expect, it, vi } from "vitest";
import { osrmProvider, routingUrl } from "./routing";

const LYON = { latitude: 45.758, longitude: 4.835 };
const VILLEURBANNE = { latitude: 45.772, longitude: 4.89 };

const answering = (body: unknown, status = 200) =>
	vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
		Response.json(body, { status }),
	);

describe("osrmProvider", () => {
	it("asks the table service, longitude first, sources before destinations", async () => {
		const fetcher = answering({ code: "Ok", durations: [[0, 812.4]] });
		const durations = await osrmProvider("http://osrm:5000", fetcher).durations(
			[LYON],
			[LYON, VILLEURBANNE],
		);
		expect(durations).toEqual([[0, 812.4]]);
		expect(fetcher.mock.calls[0]?.[0]).toBe(
			"http://osrm:5000/table/v1/driving/4.83500,45.75800;4.83500,45.75800;4.89000,45.77200?sources=0&destinations=1;2&annotations=duration",
		);
	});

	it("keeps null where there is no road", async () => {
		const provider = osrmProvider(
			"http://osrm:5000",
			answering({ code: "Ok", durations: [[null]] }),
		);
		expect(await provider.durations([LYON], [VILLEURBANNE])).toEqual([[null]]);
	});

	it("refuses an error, another shape and a table of another size", async () => {
		for (const fetcher of [
			answering({ code: "TooBig" }, 400),
			answering({ code: "NoTable" }),
			answering({ code: "Ok", durations: [[1, 2]] }),
			answering({ code: "Ok", durations: [] }),
		]) {
			await expect(
				osrmProvider("http://osrm:5000", fetcher).durations([LYON], [VILLEURBANNE]),
			).rejects.toThrow();
		}
	});
});

describe("routingUrl", () => {
	it("is null unless set, without its final slash", () => {
		expect(routingUrl({ NODE_ENV: "test" })).toBeNull();
		expect(routingUrl({ NODE_ENV: "test", ROUTING_URL: "" })).toBeNull();
		expect(routingUrl({ NODE_ENV: "test", ROUTING_URL: "http://osrm:5000/" })).toBe(
			"http://osrm:5000",
		);
	});
});
