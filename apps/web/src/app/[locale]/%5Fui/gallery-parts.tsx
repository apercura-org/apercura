import type { ReactNode } from "react";

/** A section of the gallery: its heading, then its specimens. */
export function GallerySection({
	id,
	title,
	children,
}: {
	id: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="flex flex-col gap-6">
			<h2 id={id} className="type-title text-ink">
				{title}
			</h2>
			{children}
		</section>
	);
}

/** One state of a control, named over it. */
export function Specimen({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={className}>
			<p className="type-caption mb-2 text-ink-muted">{label}</p>
			<div className="flex flex-wrap items-start gap-3">{children}</div>
		</div>
	);
}
