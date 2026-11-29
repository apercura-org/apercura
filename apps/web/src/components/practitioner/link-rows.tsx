import { TextLink } from "~/components/text-link";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";

/**
 * A short list of pages to go on to (other practitioners nearby, related guides): a heading over
 * plain links, after everything the page says about the practitioner.
 */
export function LinkRows({
	id,
	heading,
	items,
}: {
	/** The heading's id, which names the section. */
	id: string;
	heading: string;
	items: readonly { key: string | number; label: string; href: string; lang?: string }[];
}) {
	if (items.length === 0) return null;
	return (
		<section aria-labelledby={id} className={rhythm.section}>
			<h2 id={id} className={sectionTitle}>
				{heading}
			</h2>
			<ul className="flex flex-col">
				{items.map((item) => (
					<li key={item.key} lang={item.lang}>
						<TextLink href={item.href} className={standaloneLink}>
							{item.label}
						</TextLink>
					</li>
				))}
			</ul>
		</section>
	);
}
