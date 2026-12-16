import type { Executor, Transaction } from "../db-executor";

/*
 * The one place where the reminders meet what a practice pays for. By default every practice may
 * use them and nothing is recorded: the server's own cap and the practice's are the only limits.
 */

export interface SmsBilling {
	/** Whether the practice may send text messages. */
	allowed(db: Executor, organizationId: string): Promise<boolean>;
	/**
	 * Records message parts, in the transaction that marks the message as sent. `key` names the
	 * message: recording it twice must count once.
	 */
	record(
		tx: Transaction,
		usage: { organizationId: string; quantity: number; key: string },
	): Promise<void>;
}

export const smsBilling: SmsBilling = {
	allowed: async () => true,
	record: async () => {},
};
