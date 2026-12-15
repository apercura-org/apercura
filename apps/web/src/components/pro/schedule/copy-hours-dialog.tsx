"use client";

import { ISO_WEEKDAYS } from "@apercura/core/schedule";
import type { IsoWeekday } from "@apercura/core/time";
import { Button, Checkbox, Dialog, Form } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { weekdayLabel } from "~/lib/schedule-text";

/** Monday to Friday, ticked at first: most practices keep the same hours on them. */
const WORKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5];

function Targets({
	source,
	onSubmit,
}: {
	source: IsoWeekday;
	onSubmit: (targets: IsoWeekday[]) => void;
}) {
	const t = useTranslations("ScheduleEditor.hours");
	const locale = useLocale();
	const [targets, setTargets] = useState(() => WORKDAYS.filter((weekday) => weekday !== source));
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onSubmit(targets);
	};
	return (
		<Form onSubmit={submit} className="flex flex-col gap-5">
			<fieldset className="flex flex-col gap-3">
				<legend className="sr-only">{t("copyTo")}</legend>
				{ISO_WEEKDAYS.filter((weekday) => weekday !== source).map((weekday) => (
					<Checkbox
						key={weekday}
						isSelected={targets.includes(weekday)}
						onChange={(selected) =>
							setTargets((current) =>
								selected ? [...current, weekday] : current.filter((item) => item !== weekday),
							)
						}
					>
						{weekdayLabel(weekday, locale)}
					</Checkbox>
				))}
			</fieldset>
			<div>
				<Button type="submit" intent="ink">
					{t("copySubmit")}
				</Button>
			</div>
		</Form>
	);
}

/** Puts the hours of one day on the days ticked, in place of theirs. */
export function CopyHoursDialog({
	source,
	onClose,
	onCopy,
}: {
	/** The day copied, or null while the dialog is closed. */
	source: IsoWeekday | null;
	onClose: () => void;
	onCopy: (targets: IsoWeekday[]) => void;
}) {
	const t = useTranslations("ScheduleEditor.hours");
	const tEditor = useTranslations("Editor");
	return (
		<Dialog
			title={t("copyTo")}
			closeLabel={tEditor("remove.dialog.cancel")}
			isOpen={source !== null}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			{source ? (
				<Targets
					key={source}
					source={source}
					onSubmit={(targets) => {
						onCopy(targets);
						onClose();
					}}
				/>
			) : null}
		</Dialog>
	);
}
