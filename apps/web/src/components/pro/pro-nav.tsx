import { Link } from "~/i18n/navigation";
import type { PRO_ROUTES } from "~/lib/pro-routes";

/** A destination of the practitioner space. */
export interface ProNavItem {
	href: (typeof PRO_ROUTES)[keyof typeof PRO_ROUTES];
	label: string;
}

/** A group of destinations; the first one goes unnamed, under the navigation's own name. */
export interface ProNavGroup {
	title: string;
	isHeaderHidden?: boolean;
	items: readonly ProNavItem[];
}

/**
 * The practitioner space's navigation, drawn like Astryx's `SideNav` by the server (`nav-item`
 * and `nav-heading` in `theme.css`): a landmark named `label`, groups of links, the current page
 * on Astryx's selected fill (`aria-current="page"`), never the accent. No script.
 */
export function ProNav({
	label,
	groups,
	current,
	idPrefix,
}: {
	label: string;
	groups: readonly ProNavGroup[];
	current: string;
	/** Names the groups' headings apart when the navigation is printed twice (side, menu). */
	idPrefix: string;
}) {
	return (
		<nav aria-label={label}>
			<div className="flex flex-col gap-4">
				{groups.map((group, index) => {
					const id = `${idPrefix}-${index}`;
					return (
						<div key={group.title} className="flex flex-col gap-0.5">
							{group.isHeaderHidden ? null : (
								<p id={id} className="nav-heading">
									{group.title}
								</p>
							)}
							<ul
								aria-labelledby={group.isHeaderHidden ? undefined : id}
								className="flex flex-col gap-0.5"
							>
								{group.items.map((item) => (
									<li key={item.href}>
										<Link
											href={item.href}
											aria-current={item.href === current ? "page" : undefined}
											className="nav-item"
										>
											{item.label}
										</Link>
									</li>
								))}
							</ul>
						</div>
					);
				})}
			</div>
		</nav>
	);
}
