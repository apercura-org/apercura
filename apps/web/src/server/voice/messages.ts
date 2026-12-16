import "server-only";
import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { voiceMessages } from "@apercura/db/schema";
import { notify } from "~/server/notifications/notify";
import { ensureOrganizationKey, sealVoice } from "~/server/phi";

/** Keeps a message for the practice, and tells its team that there is one (never what it says). */
export async function keepMessage(
	db: Database,
	input: {
		organizationId: string;
		callId: string;
		callTurn: number;
		kind: "message" | "home_visit";
		name: string;
		phone: string | null;
		text: string;
		address: string | null;
		nowMs: number;
	},
): Promise<void> {
	const { organizationId, callId, callTurn, kind } = input;
	await ensureOrganizationKey(db, organizationId);
	await db.transaction(async (tx) => {
		const id = randomUUID();
		const seal = <Value extends string | null>(
			column: "name_enc" | "phone_enc" | "text_enc" | "address_enc",
			value: Value,
		) => sealVoice(tx, organizationId, { table: "voice_messages", column, id }, value);
		const [kept] = await tx
			.insert(voiceMessages)
			.values({
				id,
				organizationId,
				callId,
				callTurn,
				kind,
				nameEnc: await seal("name_enc", input.name),
				phoneEnc: await seal("phone_enc", input.phone),
				textEnc: await seal("text_enc", input.text),
				addressEnc: await seal("address_enc", input.address),
				createdAt: new Date(input.nowMs),
			})
			.onConflictDoNothing()
			.returning({ id: voiceMessages.id });
		if (!kept) return;
		await notify(tx, {
			to: { membersWho: { calls: ["write"] } },
			organizationId,
			kind: kind === "home_visit" ? "voice_home_visit" : "voice_message",
			params: {},
			path: "/pro/assistant",
			dedupeKey: `voice-message:${id}`,
		});
	});
}
