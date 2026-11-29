import type { ReactNode } from "react";
import { rhythm } from "~/lib/rhythm";

/**
 * The hero band (DESIGN.md, "Layout"): the one band of a home or a specialty hub, the full width
 * of the window, on `surface-hero` (the deep teal in light, a raised neutral in dark) with white
 * type. Its content keeps the page's column and left edge: what comes before the title (a hub's
 * trail), the title with its icon, its lead, then what the page puts under them (the search and
 * its quick links). `compact` is the hubs' lighter band: less padding, the headline size.
 */
export function HeroBand({
	title,
	titleAs: Title = "h1",
	lead,
	before,
	icon,
	compact = false,
	children,
}: {
	/** The page's one `h1`. */
	title: ReactNode;
	/** A paragraph instead, where the band is shown inside another page (the `/_ui` gallery). */
	titleAs?: "h1" | "p";
	/** One or two sentences under the title. */
	lead?: ReactNode;
	/** Above the title: a hub's breadcrumb trail, drawn in the band's type. */
	before?: ReactNode;
	/** Beside the title: a hub's kind of care, decorative. */
	icon?: ReactNode;
	compact?: boolean;
	children?: ReactNode;
}) {
	return (
		<div className="surface-hero">
			<div
				className={`${rhythm.column} flex flex-col ${
					compact
						? "gap-6 pt-6 pb-10 md:pt-8 md:pb-12"
						: "gap-8 pt-10 pb-12 md:pt-14 md:pb-16 lg:gap-10"
				}`}
			>
				{before ? (
					// The trail's links and current page in the band's white and quiet print.
					<div className="[--color-text-primary:var(--color-on-dark)] [--color-text-secondary:var(--color-text-on-hero-secondary)]">
						{before}
					</div>
				) : null}
				<div className="flex max-w-4xl flex-col gap-3">
					<div className="flex items-center gap-4">
						{icon ? (
							<span
								aria-hidden="true"
								className="flex size-12 shrink-0 items-center justify-center rounded-field border border-hero-pill-edge text-on-hero [&_svg]:size-7"
							>
								{icon}
							</span>
						) : null}
						<Title
							className={`${compact ? "type-headline" : "max-w-[24ch] type-display"} text-on-hero`}
						>
							{title}
						</Title>
					</div>
					{lead ? <div className="max-w-[60ch] text-lead text-on-hero-muted">{lead}</div> : null}
				</div>
				{children}
			</div>
		</div>
	);
}
