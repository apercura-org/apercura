import { type TextSpan, territoryTextBlocks } from "@apercura/core/territories";
import { Fragment } from "react";

/** Text only: an index is all that tells two parts of one text apart, and they never move. */
const Spans = ({ spans }: { spans: readonly TextSpan[] }) =>
	spans.map(({ text, strong }, index) => {
		const key = `${index}-${text}`;
		return strong ? <strong key={key}>{text}</strong> : <Fragment key={key}>{text}</Fragment>;
	});

/**
 * The text a territory wrote, in French, with its few formats (`territoryTextBlocks`). Its
 * headings come under one of level 2.
 */
export function TerritoryText({ text }: { text: string }) {
	return (
		<div lang="fr" className="flex max-w-[65ch] flex-col gap-4 break-words text-body text-ink">
			{territoryTextBlocks(text).map((block, index) => {
				const key = `${index}-${block.kind}`;
				if (block.kind === "heading") {
					return (
						<h3 key={key} className="type-subtitle">
							<Spans spans={block.spans} />
						</h3>
					);
				}
				if (block.kind === "list") {
					return (
						<ul key={key} className="flex list-disc flex-col gap-1 ps-5">
							{block.items.map((item, position) => {
								const itemKey = `${position}-${item[0]?.text ?? ""}`;
								return (
									<li key={itemKey}>
										<Spans spans={item} />
									</li>
								);
							})}
						</ul>
					);
				}
				return (
					<p key={key}>
						{block.lines.map((line, position) => {
							const lineKey = `${position}-${line[0]?.text ?? ""}`;
							return (
								<Fragment key={lineKey}>
									{position > 0 ? <br /> : null}
									<Spans spans={line} />
								</Fragment>
							);
						})}
					</p>
				);
			})}
		</div>
	);
}
