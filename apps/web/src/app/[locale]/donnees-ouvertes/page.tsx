import {
	creditedSources,
	LICENCE_OUVERTE_2,
	OPEN_DATA_FILE_NAMES,
	openDataFilePath,
	publishedFields,
} from "@apercura/core/open-data";
import {
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
} from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { ExternalLink } from "~/components/institutional";
import { JsonLd } from "~/components/json-ld";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { openDataCatalog } from "~/lib/dcat";
import { localeOf } from "~/lib/institutional";
import { OPEN_DATA_PAGE_PATH } from "~/lib/open-data-page-path";
import { standaloneLink } from "~/lib/rhythm";
import { BRAND, CONTENT_LANGUAGES, pageMetadata } from "~/lib/seo";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { getDb, hasDatabaseUrl } from "~/server/db";
import { openDataEnabled } from "~/server/open-data/config";
import { type OpenDataEdition, publishedEdition } from "~/server/open-data/read";

/** Read for each request: the page offers the edition there is, not that of the last build. */
export const instant = false;

type Props = PageProps<"/[locale]/donnees-ouvertes">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// Only France's registers are given back: France's pages only.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "OpenDataPage" });
	return pageMetadata({
		locale,
		href: OPEN_DATA_PAGE_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** A date of the page: a day, or the month an edition is named after. */
async function dates(locale: Locale) {
	const format = await getFormatter({ locale });
	const utc = { timeZone: "UTC" } as const;
	return {
		day: (value: string) =>
			format.dateTime(new Date(`${value}T12:00:00Z`), { dateStyle: "long", ...utc }),
		month: (edition: string) =>
			format.dateTime(new Date(`${edition}-01T12:00:00Z`), {
				month: "long",
				year: "numeric",
				...utc,
			}),
	};
}

/**
 * The directory's files as open data: the latest edition, what it holds and leaves out, its licence
 * and credits, how to object, and every field. Rendered on the server, with no script of its own.
 */
export default async function OpenDataPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	await connection();
	if (!openDataEnabled()) notFound();
	const t = await getTranslations({ locale, namespace: "OpenDataPage" });
	const external = (await getTranslations({ locale, namespace: "Site" }))("externalLink");
	const { day, month } = await dates(locale);
	const latest = hasDatabaseUrl() ? await publishedEdition(getDb()) : null;
	const fields = publishedFields();
	const sources = creditedSources("FR", fields);
	const trail: TrailItem[] = [{ label: t("title"), href: OPEN_DATA_PAGE_PATH }];
	const paragraph = "max-w-[65ch] text-body text-ink";
	return (
		<PublicPage locale={locale} href={OPEN_DATA_PAGE_PATH}>
			<PageGraph
				locale={locale}
				href={OPEN_DATA_PAGE_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			{latest ? (
				<JsonLd
					data={openDataCatalog({
						url: absoluteUrl(OPEN_DATA_PAGE_PATH, locale),
						origin: siteOrigin(),
						language: CONTENT_LANGUAGES[locale],
						title: t("datasetTitle"),
						description: t("metaDescription"),
						publisher: BRAND,
						edition: latest,
						sources,
					})}
				/>
			) : null}
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<PageSection
					id="files-heading"
					title={latest ? t("latest.heading", { month: month(latest.edition) }) : t("none.heading")}
					intro={
						latest
							? t("latest.intro", {
									count: latest.rowCount,
									source: day(latest.sourceDate),
									published: day(latest.publishedOn),
								})
							: t("none.body")
					}
				>
					{latest ? (
						<>
							<p className={paragraph}>{t("latest.replaces")}</p>
							<Files locale={locale} edition={latest} />
						</>
					) : null}
				</PageSection>

				<PageSection id="content-heading" title={t("content.heading")}>
					<p className={paragraph}>{t("content.holds")}</p>
					<p className={paragraph}>{t("content.leavesOut")}</p>
					<p className={paragraph}>{t("content.formulas")}</p>
				</PageSection>

				<PageSection id="licence-heading" title={t("licence.heading")} intro={t("licence.body")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{sources.map((source) => (
							<li key={source.id}>
								<ExternalLink href={source.url} externalLabel={external}>
									<span lang="fr">{source.credit}</span>
								</ExternalLink>
							</li>
						))}
					</ul>
					<p>
						<ExternalLink
							href={LICENCE_OUVERTE_2.url}
							externalLabel={external}
							className={`${standaloneLink} text-body`}
						>
							{t("licence.read")}
						</ExternalLink>
					</p>
				</PageSection>

				<PageSection id="objection-heading" title={t("objection.heading")}>
					<p className={paragraph}>{t("objection.body")}</p>
					<p className={paragraph}>{t("objection.reuse")}</p>
					<p>
						<TextLink
							href={`${getPathname({ href: "/donnees", locale })}#retrait`}
							className={`${standaloneLink} text-body`}
						>
							{t("objection.link")}
						</TextLink>
					</p>
				</PageSection>

				<PageSection id="fields-heading" title={t("fields.heading")} intro={t("fields.intro")}>
					<DataTable aria-labelledby="fields-heading" stacked>
						<DataTableHeader>
							<DataTableHeaderCell>{t("fields.name")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("fields.type")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("fields.description")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{fields.map((field) => (
								<DataTableRow key={field.name}>
									<DataTableCell label={t("fields.name")} rowHeader>
										<code className="break-all" translate="no">
											{field.name}
										</code>
									</DataTableCell>
									<DataTableCell label={t("fields.type")}>
										{t(`fields.types.${field.type}`)}
									</DataTableCell>
									<DataTableCell label={t("fields.description")}>
										{t(`fields.items.${field.name}`)}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				</PageSection>
			</PageFrame>
		</PublicPage>
	);
}

/** The files of an edition: plain links, each with its size and checksum. */
async function Files({ locale, edition }: { locale: Locale; edition: OpenDataEdition }) {
	const t = await getTranslations({ locale, namespace: "OpenDataPage.files" });
	const format = await getFormatter({ locale });
	const { month } = await dates(locale);
	const size = (bytes: number) =>
		bytes < 100_000
			? t("kilobytes", { size: format.number(bytes / 1_000, { maximumFractionDigits: 1 }) })
			: t("megabytes", { size: format.number(bytes / 1_000_000, { maximumFractionDigits: 1 }) });
	const files = OPEN_DATA_FILE_NAMES.flatMap(
		(name) => edition.files.find((file) => file.name === name) ?? [],
	);
	return (
		<DataTable caption={t("caption", { month: month(edition.edition) })} captionHidden stacked>
			<DataTableHeader>
				<DataTableHeaderCell>{t("file")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("size")}</DataTableHeaderCell>
				<DataTableHeaderCell>{t("checksum")}</DataTableHeaderCell>
			</DataTableHeader>
			<DataTableBody>
				{files.map((file) => (
					<DataTableRow key={file.name}>
						<DataTableCell label={t("file")}>
							{/* A plain anchor: a file, never a page to prefetch. */}
							<a
								href={openDataFilePath(edition.edition, file.name)}
								download
								className={`link ${standaloneLink}`}
							>
								{t(`names.${NAMES[file.name]}`)}
							</a>
						</DataTableCell>
						<DataTableCell label={t("size")}>
							<span className="whitespace-nowrap">{size(file.bytes)}</span>
						</DataTableCell>
						<DataTableCell label={t("checksum")}>
							<code className="break-all text-meta" translate="no">
								{file.sha256}
							</code>
						</DataTableCell>
					</DataTableRow>
				))}
			</DataTableBody>
		</DataTable>
	);
}

/** The files' keys in the catalogs, where a name cannot hold a dot. */
const NAMES = {
	"establishments.csv": "csv",
	"establishments.geojson": "geojson",
	"datapackage.json": "datapackage",
} as const;
