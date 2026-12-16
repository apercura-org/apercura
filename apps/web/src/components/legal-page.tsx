import {
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Fact,
	FactList,
} from "@apercura/ui";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ComponentType, ReactNode } from "react";
import {
	ExternalLink,
	InstitutionalMeta,
	LegalFactValue,
	type ProseContent,
	ProseSection,
} from "~/components/institutional";
import type { LegalFormProps } from "~/components/legal-forms";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { TextLink } from "~/components/text-link";
import { Trail } from "~/components/trail";
import { serverEnv } from "~/env";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { audienceConfig } from "~/lib/audience";
import { institutionalMetadata, localeOf } from "~/lib/institutional";
import {
	ACCESSIBILITY_STATEMENT_DATE,
	LEGAL_TEXTS_REVIEWED,
	legalFacts,
	publisherVatId,
} from "~/lib/legal";
import { LEGAL_MARKETS } from "~/lib/legal/markets";
import {
	type Block,
	type FactRow,
	LEGAL_HREFS,
	type LegalContext,
	type LegalImportStatus,
	type LegalPageKind,
	type Messages,
	type ProseRef,
	type SectionSpec,
	type SourceRow,
	type TextRef,
	type TextsRef,
} from "~/lib/legal/pages";
import type { PublicModule } from "~/lib/public-modules";
import { rhythm, standaloneLink } from "~/lib/rhythm";

/*
 * The one renderer of the institutional pages of every market (see lib/legal/pages.ts): the
 * cover, the trail and the page graph, then the market's sections in its order, each with its
 * facts, links, sources and forms. The wording comes from the page's namespace, by key.
 */

/** A link on a line of its own: a 44 px target, in the body size. */
const actionLink = `${standaloneLink} text-body font-semibold`;

async function messages(locale: Locale, namespace: string): Promise<Messages> {
	// The namespaces differ by market: they are read by key, untyped.
	return (await getTranslations({
		locale,
		namespace: namespace as "AboutPage",
	})) as unknown as Messages;
}

/**
 * The sources as the page's language names them: a registry whose name or publisher the
 * catalogs word (`Institutional.registries.<id>.name`, `.publisher`) takes those words, in the
 * page's language, instead of the registry's own (an English dataset title on an Estonian page,
 * a publisher joined by English words on a Czech one). The others keep theirs and their `lang`.
 */
async function inPageLanguage<T extends { name: string; publisher: string; lang?: string }>(
	ctx: LegalContext,
	items: readonly T[],
	idOf: (item: T) => string,
): Promise<T[]> {
	const t = await ctx.messages("Institutional");
	return items.map((item) => {
		const name = `registries.${idOf(item)}.name`;
		const publisher = `registries.${idOf(item)}.publisher`;
		if (!t.has(name) && !t.has(publisher)) return item;
		return {
			...item,
			name: t.has(name) ? t(name) : item.name,
			publisher: t.has(publisher) ? t(publisher) : item.publisher,
			// Now in the page's language; the attribution keeps its own.
			lang: undefined,
		};
	});
}

async function text(ref: TextRef, ctx: LegalContext): Promise<string> {
	if (typeof ref === "string") return ctx.t(ref);
	if (typeof ref === "function") return ref(ctx);
	if ("literal" in ref) return ref.literal;
	return (await ctx.messages(ref.ns))(ref.key);
}

async function texts(ref: TextsRef | undefined, ctx: LegalContext): Promise<string[] | undefined> {
	if (ref === undefined) return undefined;
	if (typeof ref === "function") return ref(ctx);
	if (Array.isArray(ref)) return Promise.all(ref.map((item) => text(item, ctx)));
	return ctx.t.raw(ref.raw) as string[] | undefined;
}

async function prose(ref: ProseRef, ctx: LegalContext): Promise<ProseContent> {
	if (typeof ref === "function") return prose(ref(ctx), ctx);
	if (typeof ref === "string") {
		const sections = ctx.t.raw("sections") as Record<string, ProseContent>;
		return sections[ref] ?? { heading: ref };
	}
	if ("raw" in ref) return ctx.t.raw(ref.raw) as ProseContent;
	return {
		heading: await text(ref.heading, ctx),
		body: await texts(ref.body, ctx),
		list: await texts(ref.list, ctx),
	};
}

/** The value of a fact row, or null when the row is not printed at all. */
async function factValue(row: FactRow, ctx: LegalContext, tbc: string): Promise<ReactNode | null> {
	const empty = (words: string) => <span className="text-ink-muted">{words}</span>;
	if ("fact" in row) {
		const fact = ctx.facts[row.fact];
		if (row.fact === "effectiveDate" && !fact.missing) {
			const value = ctx.format.dateTime(new Date(`${fact.value}T12:00:00Z`), { dateStyle: "long" });
			return <LegalFactValue fact={{ value, missing: false }} />;
		}
		return <LegalFactValue fact={fact} email={row.email} />;
	}
	if ("vatId" in row) return publisherVatId(serverEnv);
	if ("placeholder" in row)
		return <LegalFactValue fact={{ value: row.placeholder, missing: true }} />;
	if ("statementDate" in row) {
		const date = ctx.format.dateTime(new Date(`${ACCESSIBILITY_STATEMENT_DATE}T12:00:00Z`), {
			dateStyle: "long",
		});
		return <time dateTime={ACCESSIBILITY_STATEMENT_DATE}>{date}</time>;
	}
	if ("importDate" in row) {
		const status = await ctx.status();
		if (!status) return empty(await text(row.empty, ctx));
		const value = status[row.importDate];
		return <time dateTime={value}>{ctx.importDate(value)}</time>;
	}
	if ("date" in row) {
		const date = await row.date(ctx);
		if (!date) return empty(await text(row.empty, ctx));
		return <time dateTime={date}>{row.format ? row.format(ctx, date) : ctx.importDate(date)}</time>;
	}
	const value = typeof row.value === "function" ? await row.value(ctx) : await text(row.value, ctx);
	return value ?? empty(tbc);
}

async function Facts({ rows, ctx }: { rows: FactRow[]; ctx: LegalContext }) {
	const tbc = (await ctx.messages("Institutional"))("toBeCompleted");
	const printed = await Promise.all(
		rows.map(async (row) => {
			// The VAT number is printed only where it exists, never as a placeholder.
			if ("vatId" in row && !publisherVatId(serverEnv)) return null;
			if (row.when && !row.when(ctx)) return null;
			const value = await factValue(row, ctx, tbc);
			return {
				label: await text(row.label, ctx),
				value: row.lang ? <span lang={row.lang}>{value}</span> : value,
			};
		}),
	);
	return (
		<FactList missing={(labels) => labels}>
			{printed.map((fact) =>
				fact ? <Fact key={fact.label} label={fact.label} value={fact.value} /> : null,
			)}
		</FactList>
	);
}

/** The forms of the data pages, given by the data route only (see legal-forms.tsx). */
type FormSlot = ComponentType<LegalFormProps> | undefined;

async function BlockView({
	block,
	ctx,
	Form,
}: {
	block: Block;
	ctx: LegalContext;
	Form: FormSlot;
}): Promise<ReactNode> {
	const external = (await ctx.messages("Site"))("externalLink");
	switch (block.kind) {
		case "facts":
			return (
				<Facts
					rows={typeof block.rows === "function" ? await block.rows(ctx) : block.rows}
					ctx={ctx}
				/>
			);
		case "paragraph":
			return (
				<p
					lang={block.lang}
					data-credit={block.data}
					className={`max-w-[65ch] ${block.small ? "text-meta" : "text-body"} ${block.muted ? "text-ink-muted" : "text-ink"}`}
				>
					{await text(block.text, ctx)}
				</p>
			);
		case "paragraphs":
			return (await texts(block.texts, ctx))?.map((paragraph) => (
				<p key={paragraph} className="max-w-[65ch] text-body text-ink">
					{paragraph}
				</p>
			));
		case "link": {
			const path = getPathname({ href: block.to, locale: ctx.locale });
			return (
				<p>
					<TextLink href={block.hash ? `${path}#${block.hash}` : path} className={actionLink}>
						{await text(block.label, ctx)}
					</TextLink>
				</p>
			);
		}
		case "external": {
			const href = typeof block.href === "function" ? block.href(ctx) : block.href;
			const link = (
				<ExternalLink
					href={href}
					externalLabel={external}
					className={block.inline ? undefined : actionLink}
				>
					{await text(block.label, ctx)}
				</ExternalLink>
			);
			return block.inline ? <p className="text-body">{link}</p> : <p>{link}</p>;
		}
		case "download":
			// A plain anchor: a file, never a page to prefetch.
			return (
				<p>
					<a href={block.href} download className={`link ${actionLink}`}>
						{await text(block.label, ctx)}
					</a>
				</p>
			);
		case "subsection":
			return (
				<div id={block.id} className={`${rhythm.group} max-w-[65ch]`}>
					{block.heading ? (
						<h3 className="type-subtitle text-ink">{await text(block.heading, ctx)}</h3>
					) : null}
					<Blocks blocks={block.blocks} ctx={ctx} Form={Form} />
				</div>
			);
		case "list":
			return (
				<div className={rhythm.group}>
					{block.heading ? (
						<h3 className="type-subtitle text-ink">{await text(block.heading, ctx)}</h3>
					) : null}
					<ul className="flex max-w-[65ch] list-disc flex-col gap-1 ps-6 text-body text-ink">
						{(await texts(block.items, ctx))?.map((item) => (
							<li key={item}>{item}</li>
						))}
					</ul>
				</div>
			);
		case "sourceList":
			return (
				<ul className="flex max-w-[65ch] flex-col gap-4">
					{(await inPageLanguage(ctx, await block.items(ctx), (item) => item.id)).map((source) => (
						<li key={source.id} className="flex flex-col gap-1 text-body text-ink">
							<ExternalLink href={source.url} externalLabel={external}>
								{source.lang ? <span lang={source.lang}>{source.name}</span> : source.name}
							</ExternalLink>
							<span className="text-meta text-ink-muted" lang={source.lang}>
								{source.publisher}
							</span>
							{source.attribution ? (
								<span
									data-attribution={source.id}
									className="text-meta text-ink"
									lang={source.attribution.lang}
								>
									{source.attribution.text}
								</span>
							) : null}
							{source.note ? <span className="text-meta text-ink-muted">{source.note}</span> : null}
						</li>
					))}
				</ul>
			);
		case "sourcesTable": {
			const [caption, source, use, licence, last, rows] = await Promise.all([
				text(block.caption, ctx),
				text(block.columns.source, ctx),
				text(block.columns.use, ctx),
				text(block.columns.licence, ctx),
				text(block.columns.last, ctx),
				Promise.resolve(block.rows(ctx)).then((items) =>
					inPageLanguage(ctx, items, (item: SourceRow) => item.key),
				),
			]);
			return (
				<DataTable caption={caption} captionHidden stacked>
					<DataTableHeader>
						<DataTableHeaderCell>{source}</DataTableHeaderCell>
						<DataTableHeaderCell>{use}</DataTableHeaderCell>
						<DataTableHeaderCell>{licence}</DataTableHeaderCell>
						<DataTableHeaderCell>{last}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{rows.map((row) => (
							<DataTableRow key={row.key}>
								<DataTableCell rowHeader>
									<ExternalLink href={row.href} externalLabel={external}>
										{row.lang ? <span lang={row.lang}>{row.name}</span> : row.name}
									</ExternalLink>
									<span className="block text-meta text-ink-muted" lang={row.lang}>
										{row.publisher}
									</span>
								</DataTableCell>
								<DataTableCell label={use}>{row.use}</DataTableCell>
								<DataTableCell label={licence}>
									<ExternalLink href={row.licenceHref} externalLabel={external}>
										{row.licence}
									</ExternalLink>
									{row.attribution ? (
										<span
											data-attribution={row.key}
											className="mt-1 block text-meta text-ink-muted"
											lang={row.attribution.lang}
										>
											{row.attribution.text}
										</span>
									) : null}
									{row.note ? (
										<span className="mt-1 block text-meta text-ink-muted">{row.note}</span>
									) : null}
								</DataTableCell>
								<DataTableCell
									label={last}
									className={typeof row.last === "string" ? undefined : "tabular whitespace-nowrap"}
								>
									{typeof row.last === "string" ? (
										row.last
									) : "date" in row.last ? (
										<time dateTime={row.last.date}>{ctx.importDate(row.last.date)}</time>
									) : (
										<span className="text-ink-muted">{row.last.none}</span>
									)}
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			);
		}
		case "sourceNote":
			return (
				<p className="max-w-[65ch] text-meta text-ink-muted">
					<span className="me-1.5 font-semibold text-ink">{await text(block.label, ctx)}</span>
					{await text(block.text, ctx)}{" "}
					<ExternalLink href={block.href} externalLabel={external}>
						{await text(block.link, ctx)}
					</ExternalLink>
				</p>
			);
		case "importStatus":
			return (await ctx.status()) ? null : (
				<p className="max-w-[65ch] text-body text-ink-muted">{ctx.t("status.notImported")}</p>
			);
		case "form":
			return (
				<div className={`${rhythm.group} max-w-[65ch]`}>
					<h3 className="type-subtitle text-ink">{ctx.t(`${block.prefix}.formTitle`)}</h3>
					<p className="text-body text-ink">{ctx.t(`${block.prefix}.formBody`)}</p>
					{Form ? <Form form={block.form} locale={ctx.locale} /> : null}
				</div>
			);
	}
}

async function Blocks({
	blocks,
	ctx,
	Form,
}: {
	blocks: Block[];
	ctx: LegalContext;
	Form: FormSlot;
}) {
	return blocks.map((block, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a section's blocks keep their order.
		<BlockView key={index} block={block} ctx={ctx} Form={Form} />
	));
}

async function Section({
	spec,
	ctx,
	Form,
}: {
	spec: SectionSpec;
	ctx: LegalContext;
	Form: FormSlot;
}) {
	if (spec.draftOnly && LEGAL_TEXTS_REVIEWED) return null;
	if (spec.when && !spec.when(ctx)) return null;
	const content = await prose(spec.prose, ctx);
	return (
		<ProseSection id={spec.id} content={content}>
			{spec.blocks ? <Blocks blocks={spec.blocks} ctx={ctx} Form={Form} /> : null}
		</ProseSection>
	);
}

/** Title, description, robots and canonical of the market's page of this kind. */
export async function legalPageMetadata(
	params: Promise<{ locale: string }>,
	kind: LegalPageKind,
): Promise<Metadata> {
	const locale = await localeOf(params);
	return institutionalMetadata(
		params,
		LEGAL_MARKETS[marketOf(locale)].pages[kind].namespace,
		LEGAL_HREFS[kind],
	);
}

export async function LegalPage({
	locale,
	kind,
	modules = [],
	Form,
}: {
	locale: Locale;
	kind: LegalPageKind;
	/** Never read from the environment here: a static page would keep the build's. */
	modules?: readonly PublicModule[];
	/** The data page's forms (legal-forms.tsx), passed by the data route only. */
	Form?: ComponentType<LegalFormProps>;
}) {
	const market = LEGAL_MARKETS[marketOf(locale)];
	const spec = market.pages[kind];
	const href = LEGAL_HREFS[kind];
	const tI = await messages(locale, "Institutional");
	const format = await getFormatter({ locale });
	const facts = legalFacts(serverEnv);
	let status: Promise<LegalImportStatus> | undefined;
	const namespaces = new Map<string, Promise<Messages>>();
	const ctx: LegalContext = {
		locale,
		t: await messages(locale, spec.namespace),
		messages(namespace) {
			let found = namespaces.get(namespace);
			if (!found) {
				found = messages(locale, namespace);
				namespaces.set(namespace, found);
			}
			return found;
		},
		format,
		facts,
		env: {
			hdsHost: serverEnv.PUBLIC_HDS_HOST?.trim() || null,
			audience: audienceConfig() !== null,
		},
		modules,
		status() {
			status ??= market.status();
			return status;
		},
		importDate: (value) =>
			format.dateTime(new Date(`${value}T00:00:00Z`), { dateStyle: "long", timeZone: "UTC" }),
	};
	const title = ctx.t("title");
	const noted =
		spec.noteFacts === "all"
			? Object.values(facts)
			: (spec.noteFacts ?? []).map((fact) => facts[fact]);
	const mark =
		spec.mark === "audit"
			? tI("auditMark")
			: spec.mark === "draft" && !LEGAL_TEXTS_REVIEWED
				? tI("legalDraftMark")
				: undefined;
	return (
		<PublicPage locale={locale} href={href}>
			<PageGraph locale={locale} href={href} name={title} trail={[{ label: title, href }]} />
			<PageFrame
				trail={<Trail locale={locale} items={[{ label: title, href }]} />}
				title={title}
				lead={ctx.t("lead")}
				meta={
					<InstitutionalMeta
						mark={mark}
						note={noted.some((fact) => fact.missing) ? tI("placeholderNote") : null}
					/>
				}
			>
				{spec.sections.map((section) => (
					<Section key={section.id} spec={section} ctx={ctx} Form={Form} />
				))}
			</PageFrame>
		</PublicPage>
	);
}
