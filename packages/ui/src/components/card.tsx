import "../astryx/styles";
import { Card as AstryxCard, type CardProps } from "@astryxdesign/core/Card";

export type { CardProps };

/**
 * Astryx's card, as it comes: a surface for one discrete thing (a place of practice, the next
 * step). Server-safe. On a page, at most one card is elevated: the visitor's next step.
 *
 * A component of its own rather than a re-export: the bundler resolves a bare re-export to
 * Astryx's module and skips this one, its stylesheet import with it, and a page whose only
 * Astryx piece is this card (the home) printed it unstyled.
 */
export function Card(props: CardProps) {
	return <AstryxCard {...props} />;
}
