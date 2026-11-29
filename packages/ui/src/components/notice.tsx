import type { ReactNode } from "react";
import { cn } from "../controls";
import { AlertIcon, CheckIcon, InfoIcon } from "../icons";

const TONE_CLASS = {
	info: "notice",
	success: "notice notice-success",
	error: "notice notice-error",
} as const;

const icons = {
	info: <InfoIcon className="mt-0.5 size-6 shrink-0" />,
	success: <CheckIcon className="mt-0.5 size-6 shrink-0" />,
	error: <AlertIcon className="mt-0.5 size-6 shrink-0" />,
};

export interface NoticeProps {
	tone?: "info" | "success" | "error";
	/** Short first line, printed in bold. */
	title?: string;
	children?: ReactNode;
	/**
	 * Live region role. Errors default to `alert`, other tones to `status`, so a
	 * notice that appears after an action is announced.
	 */
	role?: "alert" | "status" | "none";
	className?: string;
}

/**
 * A notice that tells the reader what just happened and what to do next, drawn like Astryx's
 * `Banner` (a muted panel; `success` and `error` on Astryx's status washes) and rendered on the
 * server. Meaning is carried by the icon and the words, never by colour alone.
 */
export function Notice({ tone = "info", title, children, role, className }: NoticeProps) {
	const liveRole = role ?? (tone === "error" ? "alert" : "status");
	return (
		<div
			role={liveRole === "none" ? undefined : liveRole}
			className={cn(TONE_CLASS[tone], className)}
		>
			{icons[tone]}
			<div className="flex min-w-0 flex-col gap-1 text-meta">
				{title ? <p className="font-semibold">{title}</p> : null}
				{children ? <div>{children}</div> : null}
			</div>
		</div>
	);
}
