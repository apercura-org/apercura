import { API_COUNTRIES } from "@apercura/core/api";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openApiDocument } from "./openapi";
import * as schemas from "./schemas";

/*
 * The OpenAPI document is written by hand, the answers and the parameters are read by zod: what
 * one says and the other does not is a lie told to whoever writes a client.
 */

type Json = Record<string, unknown>;

const document = openApiDocument();
const components = document.components.schemas as Record<string, Json>;

/** What matters of a JSON Schema: types, fields, which are required, enumerations. */
function shapeOf(schema: Json): unknown {
	if (typeof schema.$ref === "string") {
		const name = schema.$ref.replace("#/components/schemas/", "");
		const target = components[name];
		if (!target) throw new Error(`Unknown component ${name}`);
		return shapeOf(target);
	}
	if (Array.isArray(schema.anyOf)) {
		const shapes = (schema.anyOf as Json[]).map(shapeOf);
		// `string or null`, written as two schemas by zod and as one by hand.
		return shapes.every((shape) => Array.isArray(shape)) ? shapes.flat().sort() : shapes;
	}
	if (schema.type === "object") {
		const fields = Object.entries(schema.properties as Record<string, Json>);
		return {
			fields: Object.fromEntries(fields.map(([name, field]) => [name, shapeOf(field)])),
			required: [...((schema.required as string[] | undefined) ?? [])].sort(),
			closed: schema.additionalProperties === false,
		};
	}
	if (schema.type === "array") return { items: shapeOf(schema.items as Json) };
	if (schema.enum) return { values: schema.enum };
	return [schema.type].flat().sort();
}

const COMPONENTS: Record<string, z.ZodType> = {
	Credit: schemas.creditSchema,
	Location: schemas.locationSchema,
	Billing: schemas.billingSchema,
	Practitioner: schemas.practitionerSchema,
	Establishment: schemas.establishmentSchema,
	Place: schemas.placeSchema,
	Duty: schemas.dutySchema,
	PractitionerList: schemas.practitionerListSchema,
	PractitionerAnswer: schemas.practitionerAnswerSchema,
	EstablishmentList: schemas.establishmentListSchema,
	EstablishmentAnswer: schemas.establishmentAnswerSchema,
	PlaceList: schemas.placeListSchema,
	DutyList: schemas.dutyListSchema,
	Problem: schemas.problemSchema,
};

const QUERIES: Record<string, { schema: z.ZodType; answer: string }> = {
	"/practitioners": { schema: schemas.practitionersQuery, answer: "PractitionerList" },
	"/practitioners/{id}": { schema: schemas.practitionerQuery, answer: "PractitionerAnswer" },
	"/establishments": { schema: schemas.establishmentsQuery, answer: "EstablishmentList" },
	"/establishments/{id}": { schema: schemas.establishmentQuery, answer: "EstablishmentAnswer" },
	"/pharmacies-on-duty": { schema: schemas.dutyQuery, answer: "DutyList" },
	"/places": { schema: schemas.placesQuery, answer: "PlaceList" },
};

type Parameter = { name: string; in: string; required: boolean; schema: Json };
const paths = document.paths as unknown as Record<
	string,
	{ get: { parameters: Parameter[]; responses: Record<string, { content?: Json }> } }
>;
const parametersOf = (path: string) =>
	(paths[path]?.get.parameters ?? []).filter((parameter) => parameter.in === "query");

describe("the OpenAPI document", () => {
	it("describes every schema of the answers, and no other", () => {
		expect(Object.keys(components).sort()).toEqual(Object.keys(COMPONENTS).sort());
	});

	it.each(Object.keys(COMPONENTS))("describes %s as the API answers it", (name) => {
		const schema = COMPONENTS[name] as z.ZodType;
		expect(shapeOf(components[name] as Json)).toEqual(shapeOf(z.toJSONSchema(schema) as Json));
	});

	it("says what each field is", () => {
		for (const [name, component] of Object.entries(components)) {
			for (const [field, schema] of Object.entries(component.properties as Record<string, Json>)) {
				if (schema.$ref || schema.anyOf || schema.type === "object") continue;
				expect(schema.description, `${name}.${field}`).toBeTruthy();
			}
		}
	});

	it("describes every address, with its answer", () => {
		expect(Object.keys(paths).sort()).toEqual(Object.keys(QUERIES).sort());
		for (const [path, { answer }] of Object.entries(QUERIES)) {
			expect(paths[path]?.get.responses["200"]?.content, path).toEqual({
				"application/json": { schema: { $ref: `#/components/schemas/${answer}` } },
			});
		}
	});

	it.each(Object.entries(QUERIES))("names the parameters of %s", (path, { schema }) => {
		const read = z.toJSONSchema(schema, { io: "input" }) as {
			properties: Record<string, Json>;
			required?: string[];
		};
		const described = parametersOf(path);
		expect(described.map((parameter) => parameter.name).sort()).toEqual(
			Object.keys(read.properties).sort(),
		);
		expect(
			described.filter((parameter) => parameter.required).map((parameter) => parameter.name),
		).toEqual(read.required ?? []);
		for (const { name, schema: written } of described) {
			if (!written.enum) continue;
			expect(written.enum, name).toEqual(read.properties[name]?.enum);
			expect(written.default, name).toEqual(read.properties[name]?.default);
		}
	});

	it("gives the bounds the API applies", () => {
		for (const [path, { schema }] of Object.entries(QUERIES)) {
			const base = path === "/pharmacies-on-duty" ? { country: API_COUNTRIES.duty[0] } : {};
			for (const { name, schema: written } of parametersOf(path)) {
				const { minimum, maximum } = written as { minimum?: number; maximum?: number };
				// A circle is three parameters: the other two are given with each.
				const circle = ["lat", "lon", "radius_km"].includes(name)
					? { lat: "1", lon: "1", radius_km: "1" }
					: {};
				const accepts = (value: number) =>
					schema.safeParse({ ...base, ...circle, [name]: String(value) }).success;
				if (maximum !== undefined) {
					expect(accepts(maximum), `${path} ${name} ${maximum}`).toBe(true);
					expect(accepts(maximum + 1), `${path} ${name} ${maximum + 1}`).toBe(false);
				}
				if (minimum !== undefined) {
					expect(accepts(minimum), `${path} ${name} ${minimum}`).toBe(true);
					expect(accepts(minimum - 1), `${path} ${name} ${minimum - 1}`).toBe(false);
				}
			}
		}
	});
});
