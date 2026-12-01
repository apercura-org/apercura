import {
	BabyIcon,
	BrainIcon,
	BuildingIcon,
	CareIcon,
	ChevronDownIcon,
	ChevronRightIcon,
	EyeIcon,
	HeartPulseIcon,
	type IconProps,
	PillIcon,
	StethoscopeIcon,
	SyringeIcon,
	ToothIcon,
} from "@apercura/ui";
import NextLink from "next/link";
import type { ComponentType } from "react";
import type { CountLink } from "~/components/link-columns";
import { TextLink } from "~/components/text-link";
import { type CareKind, careKind } from "~/lib/care-kind";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/*
 * The homes' tiles and compact lists (DESIGN.md, "Pills and tiles"): the specialties as tiles,
 * each one link with its icon, its label and its count; the places as a compact list in
 * columns. Rendered on the server, the icons inline SVG: no script.
 */

const CARE_ICONS: Readonly<Record<CareKind, ComponentType<IconProps>>> = {
	doctor: StethoscopeIcon,
	dentist: ToothIcon,
	midwife: BabyIcon,
	nurse: SyringeIcon,
	mind: BrainIcon,
	eye: EyeIcon,
	heart: HeartPulseIcon,
	child: BabyIcon,
	pharmacy: PillIcon,
	facility: BuildingIcon,
	other: CareIcon,
};

/** A tile: the container's corners, a hairline edge, no shadow; the edge firms up on hover. */
export const tileClass =
	"rounded-panel border border-rule-soft transition-colors hover:border-field-edge hover:bg-paper-shade";

/**
 * A quick link to a listing on the page's surface (a hub's other listings): a pill, Astryx's
 * full radius, the emphasised edge; a 44 px target. On the hero band the pills take its colours.
 */
export const pillClass =
	"inline-flex min-h-11 items-center rounded-full border border-field-edge px-4 text-meta font-medium text-ink no-underline transition-colors hover:bg-paper-shade hover:underline";

/** The square an icon sits in: the muted ground, the control's corners. */
export const iconWell =
	"flex size-11 shrink-0 items-center justify-center rounded-field bg-paper-shade text-ink";

const TILE_GRID = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";

/** The icon of a listing's kind of care (its slug names it), drawn inline, decorative. */
export function CareKindIcon({ slug, className }: { slug: string; className?: string }) {
	const Icon = CARE_ICONS[careKind(slug)];
	return <Icon className={className} />;
}

function Tiles({
	items,
	count,
	icons,
	closing,
}: {
	items: readonly CountLink[];
	count: (value: number, key: string | number) => string;
	/** Each tile's kind of care, from its key (a listing's slug). Places have none. */
	icons: boolean;
	/** A last tile after the items: the directory by place, on a hub. */
	closing?: { label: string; href: string };
}) {
	return (
		<ul className={icons ? TILE_GRID : `${TILE_GRID} max-sm:grid-cols-2`}>
			{items.map((item) => (
				<li key={item.key}>
					<NextLink
						href={item.href}
						className={`${tileClass} group flex h-full min-h-20 items-center gap-4 p-4 text-ink no-underline`}
					>
						{icons ? (
							<span className={`${iconWell} group-hover:bg-paper`}>
								<CareKindIcon slug={String(item.key)} className="size-6" />
							</span>
						) : null}
						<span className="flex min-w-0 flex-col">
							<span className="text-body font-medium leading-snug [overflow-wrap:anywhere] group-hover:underline">
								{item.label}
							</span>
							<span className="tabular text-meta text-ink-muted">
								{count(item.count, item.key)}
							</span>
						</span>
					</NextLink>
				</li>
			))}
			{closing ? (
				<li>
					<NextLink
						href={closing.href}
						className={`${tileClass} group flex h-full min-h-20 items-center justify-between gap-4 border-dashed p-4 text-ink no-underline`}
					>
						<span className="text-body font-medium leading-snug group-hover:underline">
							{closing.label}
						</span>
						<ChevronRightIcon className="size-5 shrink-0 text-ink-muted rtl:rotate-180" />
					</NextLink>
				</li>
			) : null}
		</ul>
	);
}

/**
 * Tiles, the first `shown` on the page and the others behind a disclosure, a `<details>` that
 * works without JavaScript.
 */
function ShortTiles({
	items,
	count,
	more,
	shown,
	icons,
	closing,
}: {
	items: readonly CountLink[];
	count: (value: number, key: string | number) => string;
	more: string;
	shown: number;
	icons: boolean;
	closing?: { label: string; href: string };
}) {
	const rest = items.slice(shown);
	return (
		<div className={rhythm.group}>
			<Tiles items={items.slice(0, shown)} count={count} icons={icons} closing={closing} />
			{rest.length > 0 ? (
				<details className="group/more">
					<summary
						className={`${standaloneLink} cursor-pointer list-none gap-2 rounded-field text-ink [&::-webkit-details-marker]:hidden`}
					>
						<ChevronDownIcon className="size-5 group-open/more:rotate-180" />
						{more}
					</summary>
					<div className="pt-2">
						<Tiles items={rest} count={count} icons={icons} />
					</div>
				</details>
			) : null}
		</div>
	);
}

/**
 * The specialties (or a market's kinds of practice or facility) as tiles with the icon of their
 * kind of care, the first `shown` on the page and the others behind a disclosure. The tile's key
 * is the listing's slug, which names its kind of care.
 */
export function SpecialtyTiles({
	items,
	count,
	more,
	shown = 8,
}: {
	items: readonly CountLink[];
	count: (value: number, key: string | number) => string;
	/** The disclosure's label ("Show more"). */
	more: string;
	shown?: number;
}) {
	return <ShortTiles items={items} count={count} more={more} shown={shown} icons />;
}

/**
 * A hub's places (departments, regions) as tiles with their counts, the largest first, closed
 * by a tile to the directory by place; the others behind a disclosure.
 */
export function PlaceTiles({
	items,
	count,
	more,
	closing,
	shown = 11,
}: {
	items: readonly CountLink[];
	count: (value: number, key: string | number) => string;
	more: string;
	closing: { label: string; href: string };
	shown?: number;
}) {
	return (
		<ShortTiles
			items={items}
			count={count}
			more={more}
			shown={shown}
			icons={false}
			closing={closing}
		/>
	);
}

/**
 * Places as a compact list in columns (two on a phone, up to four), each a 44 px line with its
 * count after it, the first `shown` and the others behind a disclosure.
 */
export function PlaceColumns({
	items,
	count,
	more,
	shown = 16,
}: {
	items: readonly CountLink[];
	count: (value: number, key: string | number) => string;
	more: string;
	shown?: number;
}) {
	const list = (places: readonly CountLink[]) => (
		<ul className="columns-1 gap-x-8 min-[30rem]:columns-2 md:columns-3 lg:columns-4">
			{places.map((place) => (
				// One line of text: the name wraps as words do, the count never splits from its unit.
				<li key={place.key} className="min-h-11 break-inside-avoid py-2 text-body">
					<TextLink href={place.href}>{place.label}</TextLink>{" "}
					<span className="whitespace-nowrap tabular text-meta text-ink-muted">
						{count(place.count, place.key)}
					</span>
				</li>
			))}
		</ul>
	);
	const rest = items.slice(shown);
	return (
		<div className={rhythm.group}>
			{list(items.slice(0, shown))}
			{rest.length > 0 ? (
				<details className="group/more">
					<summary
						className={`${standaloneLink} cursor-pointer list-none gap-2 rounded-field text-ink [&::-webkit-details-marker]:hidden`}
					>
						<ChevronDownIcon className="size-5 group-open/more:rotate-180" />
						{more}
					</summary>
					{list(rest)}
				</details>
			) : null}
		</div>
	);
}
