/** An error the API answers as `application/problem+json` (RFC 9457). */
export class ApiProblem extends Error {
	constructor(
		readonly status: number,
		/** Stable, for programs. */
		readonly code: string,
		/** For the developer who reads it. */
		readonly detail: string,
		readonly headers: Record<string, string> = {},
	) {
		super(code);
		this.name = "ApiProblem";
	}
}

const TITLES: Record<number, string> = {
	400: "Bad request",
	401: "Unauthorized",
	403: "Forbidden",
	404: "Not found",
	429: "Too many requests",
	500: "Internal server error",
};

export function problemResponse(problem: ApiProblem, headers: Record<string, string> = {}) {
	return Response.json(
		{
			type: "about:blank",
			title: TITLES[problem.status] ?? "Error",
			status: problem.status,
			code: problem.code,
			detail: problem.detail,
		},
		{
			status: problem.status,
			headers: {
				"Cache-Control": "no-store",
				...headers,
				...problem.headers,
				"Content-Type": "application/problem+json",
			},
		},
	);
}
