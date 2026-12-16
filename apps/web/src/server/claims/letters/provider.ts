/**
 * Who posts the letters. A postal service with an API takes each one as it is asked for and may say
 * it has left; without one, the administrators print the day's letters from their queue, post them
 * and say so (docs/claim-by-post.md).
 */
export interface LetterProvider {
	readonly id: string;
	/** Takes a letter just asked for: `queued`, a person handles it; `sent`, it has left already. */
	submit(letterId: string): Promise<"queued" | "sent">;
}

/** Nothing to call: a letter asked for is in the queue as soon as its row exists. */
const manualQueue: LetterProvider = { id: "manual", submit: async () => "queued" };

/** The instance's provider: the manual queue is the only one there is. */
export const letterProvider = (): LetterProvider => manualQueue;
