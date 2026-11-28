import "../astryx/styles";
import {
	MetadataList as AstryxMetadataList,
	MetadataListItem as AstryxMetadataListItem,
	type MetadataListItemProps,
	type MetadataListProps,
} from "@astryxdesign/core/MetadataList";

export type { MetadataListItemProps, MetadataListProps };

/*
 * Astryx's metadata list, as it comes: labelled values (a row of figures, a record's facts).
 * Components of their own rather than re-exports: the bundler resolves a bare re-export to
 * Astryx's module and skips this one, its stylesheet import with it (see `card.tsx`).
 */

export function MetadataList(props: MetadataListProps) {
	return <AstryxMetadataList {...props} />;
}

export function MetadataListItem(props: MetadataListItemProps) {
	return <AstryxMetadataListItem {...props} />;
}
