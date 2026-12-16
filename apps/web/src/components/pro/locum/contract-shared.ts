"use client";

import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useTRPCClient } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";

type Outputs = inferRouterOutputs<AppRouter>["locum"]["contracts"];
type Inputs = inferRouterInputs<AppRouter>["locum"]["contracts"];
export type Contracts = Outputs["mine"]["ofEngagement"];
export type Contract = Contracts["contracts"][number];

/** Runs one action on a contract, says how it went, and answers the code of a refusal. */
export type Act = (action: () => Promise<unknown>, done: string) => Promise<string | null>;

/** The actions of the side that reads: the practice's when `organizationId` is set. */
export function useContractApi(organizationId: string | null) {
	const { mine, practice } = useTRPCClient().locum.contracts;
	const org = organizationId === null ? null : { organizationId };
	return {
		read: (input: Inputs["mine"]["read"]) =>
			org ? practice.read.mutate({ ...org, ...input }) : mine.read.mutate(input),
		sign: (input: Inputs["mine"]["sign"]) =>
			org ? practice.sign.mutate({ ...org, ...input }) : mine.sign.mutate(input),
		signedOnPaper: (input: Inputs["mine"]["signedOnPaper"]) =>
			org ? practice.signedOnPaper.mutate({ ...org, ...input }) : mine.signedOnPaper.mutate(input),
		sentToCouncil: (input: Inputs["mine"]["sentToCouncil"]) =>
			org ? practice.sentToCouncil.mutate({ ...org, ...input }) : mine.sentToCouncil.mutate(input),
		keep: (input: Inputs["mine"]["keep"]) =>
			org ? practice.keep.mutate({ ...org, ...input }) : mine.keep.mutate(input),
		complete: mine.complete.mutate,
		requestChange: mine.requestChange.mutate,
		/** What only the practice does; null on the locum's side. */
		practice: org && {
			save: (input: Omit<Inputs["practice"]["save"], "organizationId">) =>
				practice.save.mutate({ ...org, ...input }),
			propose: (input: Omit<Inputs["practice"]["propose"], "organizationId">) =>
				practice.propose.mutate({ ...org, ...input }),
			reopen: (input: Omit<Inputs["practice"]["reopen"], "organizationId">) =>
				practice.reopen.mutate({ ...org, ...input }),
			abandon: (input: Omit<Inputs["practice"]["abandon"], "organizationId">) =>
				practice.abandon.mutate({ ...org, ...input }),
		},
	};
}
export type ContractApi = ReturnType<typeof useContractApi>;

/** Where the PDF of a contract is read. */
export const contractUrl = (
	contractId: string,
	organizationId: string | null,
	unsigned = false,
) => {
	const query = new URLSearchParams({
		...(organizationId ? { organizationId } : {}),
		...(unsigned ? { document: "unsigned" } : {}),
	}).toString();
	return `/api/pro/locum/contracts/${contractId}${query ? `?${query}` : ""}`;
};
