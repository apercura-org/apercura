import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	territoryContentSchema,
	territoryReasonSchema,
	territorySetupSchema,
} from "~/lib/territory-schema";
import { cacheTags } from "~/server/cache-tags";
import { expireTag } from "~/server/refresh";
import {
	addTerritoryEditor,
	createTerritory,
	listTerritories,
	removeTerritoryEditor,
	reviewDraft,
	setTerritoryOnline,
	type TerritoryAdmin,
	territoryForAdmin,
	updateTerritory,
} from "~/server/territories/admin";
import { TERRITORY_SETTINGS, territoriesEnabled } from "~/server/territories/config";
import { territoryTrpc } from "~/server/territories/errors";
import { territoryFigures } from "~/server/territories/figures";
import {
	editsTerritory,
	removeDraftLogo,
	saveDraft,
	submitDraft,
	territoriesOf,
	territoryWithDraft,
} from "~/server/territories/service";
import { createTRPCRouter, mfaProcedure, platformAdminProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!territoriesEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "TERRITORIES_DISABLED" });
	}
}

const territoryId = z.object({ territoryId: z.uuid() });
const draftAt = territoryId.extend({ revision: z.number().int().positive() });

/** A member of the territory itself. The membership is read at each call, never kept in a session. */
const editorProcedure = mfaProcedure.input(territoryId).use(async ({ ctx, input, next }) => {
	if (!(await editsTerritory(ctx.db(), input.territoryId, ctx.user.id))) {
		throw new TRPCError({ code: "FORBIDDEN" });
	}
	assertEnabled();
	return next();
});

const adminProcedure = platformAdminProcedure.use(({ ctx, next }) => {
	assertEnabled();
	const admin: TerritoryAdmin = { userId: ctx.user.id, headers: ctx.headers };
	return next({ ctx: { admin } });
});

/**
 * The pages of territories (FEATURE_TERRITORIES, docs/territories.md). An editor writes a text and
 * sends it; what is online, where and by whom is an administrator's decision.
 */
export const territoriesRouter = createTRPCRouter({
	/** The territories the signed-in person writes the page of. */
	mine: mfaProcedure.query(({ ctx }) => {
		assertEnabled();
		return territoriesOf(ctx.db(), ctx.user.id);
	}),

	get: editorProcedure.query(({ ctx, input }) =>
		territoryTrpc(() => territoryWithDraft(ctx.db(), input.territoryId)),
	),

	figures: editorProcedure.query(({ ctx, input }) =>
		territoryFigures(ctx.db(), input.territoryId, nowOf(ctx)),
	),

	save: editorProcedure
		.input(draftAt.extend({ content: territoryContentSchema }))
		.mutation(({ ctx, input }) => territoryTrpc(() => saveDraft(ctx.db(), input))),

	removeLogo: editorProcedure
		.input(draftAt)
		.mutation(({ ctx, input }) => territoryTrpc(() => removeDraftLogo(ctx.db(), input))),

	submit: editorProcedure.input(draftAt).mutation(async ({ ctx, input }) => {
		await limit(ctx, `territory-submit:${input.territoryId}`, TERRITORY_SETTINGS.submissions);
		await territoryTrpc(() => submitDraft(ctx.db(), { ...input, nowMs: nowOf(ctx) }));
	}),

	adminList: adminProcedure.query(({ ctx }) => listTerritories(ctx.db())),

	adminGet: adminProcedure
		.input(territoryId)
		.query(({ ctx, input }) => territoryTrpc(() => territoryForAdmin(ctx.db(), input.territoryId))),

	create: adminProcedure
		.input(territorySetupSchema)
		.mutation(({ ctx, input }) => territoryTrpc(() => createTerritory(ctx.db(), input, ctx.admin))),

	update: adminProcedure
		.input(territoryId.extend({ setup: territorySetupSchema }))
		.mutation(async ({ ctx, input }) => {
			await territoryTrpc(() =>
				updateTerritory(ctx.db(), input.territoryId, input.setup, ctx.admin),
			);
			expireTag(cacheTags.territory(input.territoryId));
		}),

	setOnline: adminProcedure
		.input(territoryId.extend({ online: z.boolean() }))
		.mutation(({ ctx, input }) =>
			territoryTrpc(() =>
				setTerritoryOnline(ctx.db(), input.territoryId, input.online, nowOf(ctx), ctx.admin),
			),
		),

	addEditor: adminProcedure
		.input(territoryId.extend({ email: z.string().trim().max(200).pipe(z.email()) }))
		.mutation(({ ctx, input }) =>
			territoryTrpc(() => addTerritoryEditor(ctx.db(), input.territoryId, input.email, ctx.admin)),
		),

	removeEditor: adminProcedure
		.input(territoryId.extend({ userId: z.string().min(1).max(64) }))
		.mutation(({ ctx, input }) =>
			territoryTrpc(() =>
				removeTerritoryEditor(ctx.db(), input.territoryId, input.userId, ctx.admin),
			),
		),

	approve: adminProcedure
		.input(draftAt)
		.mutation(({ ctx, input }) =>
			territoryTrpc(() => reviewDraft(ctx.db(), { ...input, refusal: null, admin: ctx.admin })),
		),

	refuse: adminProcedure
		.input(draftAt.extend({ reason: territoryReasonSchema }))
		.mutation(({ ctx, input }) =>
			territoryTrpc(() =>
				reviewDraft(ctx.db(), {
					territoryId: input.territoryId,
					revision: input.revision,
					refusal: input.reason,
					admin: ctx.admin,
				}),
			),
		),
});
