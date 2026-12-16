import { connection } from "next/server";
import { postedContractSchema } from "~/lib/locum-contract-schema";
import { verifyProof } from "~/server/booking/proof";
import { getDb } from "~/server/db";
import { readBodyCapped, tooLarge } from "~/server/http/body";
import { refuseCrossSite } from "~/server/http/same-origin";
import { contractsEnabled } from "~/server/locum/config";
import { contractPdf } from "~/server/locum/contract-pdf";
import { clientRateLimitKey, consumeRateLimit } from "~/server/rate-limit";

/** Contracts per client and hour: enough to correct a few mistakes. */
const LIMIT = { max: 10, windowSeconds: 60 * 60 };
/** A full form with six months of days, with room to spare. */
const MAX_BYTES = 64 * 1024;

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/**
 * The public generator (`/remplacement/contrat`): the posted form comes back as a PDF, at once.
 * Nothing typed is stored or logged, and an answer never repeats it. No account, so an ALTCHA
 * proof of work and a limit per client, as the other anonymous forms.
 */
export async function POST(request: Request) {
	await connection();
	if (!contractsEnabled()) return refuse("NOT_FOUND", 404);
	const crossSite = refuseCrossSite(request);
	if (crossSite) return crossSite;
	const db = getDb();
	if (!(await consumeRateLimit(db, clientRateLimitKey("locum-contract", request.headers), LIMIT))) {
		return refuse("TOO_MANY_REQUESTS", 429);
	}
	const body = await readBodyCapped(request, MAX_BYTES);
	if (!body) return tooLarge();
	let posted: { contract?: unknown; altcha?: unknown };
	try {
		posted = Object(JSON.parse(new TextDecoder().decode(body)));
	} catch {
		return refuse("INVALID", 400);
	}
	// The form first: a mistake does not cost the proof, which serves once.
	const contract = postedContractSchema.safeParse(posted.contract);
	if (!contract.success) return refuse("INVALID", 400);
	const proven =
		typeof posted.altcha === "string" &&
		(await verifyProof(
			{ rateLimit: (key, rule) => consumeRateLimit(db, key, rule) },
			posted.altcha,
		));
	if (!proven) return refuse("PROOF", 400);
	// To the day, so two downloads of the same form on one day are the same file.
	const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
	const { bytes } = await contractPdf(contract.data, { date, identity: null });
	return new Response(bytes, {
		headers: {
			"content-type": "application/pdf",
			"content-disposition": 'attachment; filename="contrat-de-remplacement.pdf"',
			"cache-control": "no-store, private",
			"x-content-type-options": "nosniff",
		},
	});
}
