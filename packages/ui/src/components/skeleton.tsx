import { cn } from "../controls";

const SHAPES = {
	line: "h-[1.1em] w-full",
	block: "h-24 w-full",
	seal: "size-20 rounded-full",
} as const;

export interface SkeletonProps {
	shape?: keyof typeof SHAPES;
	/** Replaces the shape's size (`cn` does not merge: no two classes set the same property). */
	className?: string;
}

/**
 * Placeholder while content loads, drawn like Astryx's `Skeleton`, rendered on the server.
 * Decorative: pair it with a status message for screen readers.
 */
export function Skeleton({ shape = "line", className }: SkeletonProps) {
	return <span aria-hidden="true" className={cn("skeleton", className ?? SHAPES[shape])} />;
}

export interface SkeletonTextProps {
	lines?: number;
	className?: string;
	/** Text announced to assistive technology while loading, e.g. "Loading the page". */
	label: string;
}

/** A few lines standing in for a paragraph, with an announced loading label. */
export function SkeletonText({ lines = 3, className, label }: SkeletonTextProps) {
	return (
		<div role="status" className={cn("flex flex-col gap-2.5", className)}>
			<span className="sr-only">{label}</span>
			{Array.from({ length: lines }, (_, index) => (
				<Skeleton
					// biome-ignore lint/suspicious/noArrayIndexKey: static placeholder lines
					key={index}
					className={index === lines - 1 ? "h-[1.1em] w-3/5" : undefined}
				/>
			))}
		</div>
	);
}
