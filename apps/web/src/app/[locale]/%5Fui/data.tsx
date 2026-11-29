"use client";

import {
	Badge,
	Button,
	Cell,
	Checkbox,
	Column,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	EmptyState,
	Form,
	Row,
	Skeleton,
	SkeletonText,
	Table,
	TableBody,
	TableHeader,
	TextField,
} from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { SAMPLE_PRACTITIONERS } from "./fixtures";
import { GallerySection as Section, Specimen } from "./gallery-parts";

type SortDescriptor = { column: string | number; direction: "ascending" | "descending" };

/** Badges and tables, loading and empty states, and a form's validation. */
export function GalleryData() {
	const t = useTranslations("Gallery");
	const tPage = useTranslations("Practitioner");
	const locale = useLocale();
	const [sort, setSort] = useState<SortDescriptor>({ column: "name", direction: "ascending" });
	const [formValid, setFormValid] = useState(false);

	const rows = useMemo(() => {
		const sorted = [...SAMPLE_PRACTITIONERS].sort((a, b) => {
			const key = sort.column as "name" | "town";
			return a[key].localeCompare(b[key], locale);
		});
		return sort.direction === "descending" ? sorted.reverse() : sorted;
	}, [sort, locale]);

	return (
		<>
			<Section id="g-data" title={t("sections.data")}>
				<Specimen label={t("labels.badge")}>
					<Badge>{t("data.badgeInk")}</Badge>
					<Badge tone="stamp">{t("data.badgeStamp")}</Badge>
					<Badge tone="error">{t("data.badgeError")}</Badge>
				</Specimen>
				<Table
					aria-label={t("data.tableLabel")}
					sortDescriptor={sort}
					onSortChange={(next) => setSort(next as SortDescriptor)}
				>
					<TableHeader>
						<Column id="name" isRowHeader allowsSorting>
							{t("data.colName")}
						</Column>
						<Column id="profession">{t("data.colProfession")}</Column>
						<Column id="town" allowsSorting>
							{t("data.colTown")}
						</Column>
						<Column id="status">{t("data.colStatus")}</Column>
					</TableHeader>
					<TableBody items={rows}>
						{(item) => (
							<Row id={item.id}>
								<Cell>{item.name}</Cell>
								<Cell>{tPage(`professions.${item.profession}`)}</Cell>
								<Cell>{item.town}</Cell>
								<Cell>
									<Badge tone={item.status === "verified" ? "stamp" : "ink"}>
										{tPage(`status.${item.status}`)}
									</Badge>
								</Cell>
							</Row>
						)}
					</TableBody>
				</Table>
				<DataTable caption={t("data.staticCaption")}>
					<DataTableHeader>
						<DataTableHeaderCell>{t("data.colDay")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("data.colMorning")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("data.colAfternoon")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						<DataTableRow>
							<DataTableCell rowHeader>
								<span className="font-semibold">{t("data.monday")}</span>
							</DataTableCell>
							<DataTableCell>08:30–12:00</DataTableCell>
							<DataTableCell>14:00–18:00</DataTableCell>
						</DataTableRow>
						<DataTableRow>
							<DataTableCell rowHeader>
								<span className="font-semibold">{t("data.tuesday")}</span>
							</DataTableCell>
							<DataTableCell>08:30–12:00</DataTableCell>
							<DataTableCell className="text-ink-muted">{t("data.closed")}</DataTableCell>
						</DataTableRow>
					</DataTableBody>
				</DataTable>
			</Section>

			<Section id="g-feedback" title={t("sections.feedback")}>
				<div className="grid gap-6 md:grid-cols-2">
					<div className="flex items-start gap-4">
						<Skeleton shape="seal" />
						<SkeletonText className="flex-1" lines={4} label={t("feedback.loadingLabel")} />
					</div>
					<EmptyState
						headingLevel={3}
						title={t("feedback.emptyTitle")}
						description={t("feedback.emptyBody")}
						action={<Button intent="ink">{t("feedback.emptyAction")}</Button>}
					/>
				</div>
			</Section>

			<Section id="g-form" title={t("sections.form")}>
				<Form
					className="max-w-xl"
					aria-labelledby="g-form-heading"
					onSubmit={(event) => {
						event.preventDefault();
						setFormValid(true);
					}}
				>
					<h3 id="g-form-heading" className="type-subtitle">
						{t("form.heading")}
					</h3>
					<TextField
						name="firstName"
						label={t("form.firstName")}
						isRequired
						errorMessage={t("form.required")}
					/>
					<TextField
						name="lastName"
						label={t("form.lastName")}
						isRequired
						errorMessage={t("form.required")}
					/>
					<Checkbox isRequired>{t("choices.terms")}</Checkbox>
					<div className="flex items-center gap-4">
						<Button intent="stamp" type="submit">
							{t("form.submit")}
						</Button>
						<p role="status" className="text-meta text-ink">
							{formValid ? t("form.success") : ""}
						</p>
					</div>
				</Form>
			</Section>
		</>
	);
}
