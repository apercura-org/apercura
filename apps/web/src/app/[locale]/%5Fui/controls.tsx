"use client";

import {
	Button,
	Calendar,
	Checkbox,
	ComboBox,
	DatePicker,
	Link,
	LinkButton,
	ListBoxItem,
	OtpField,
	Radio,
	RadioGroup,
	SearchField,
	Select,
	Switch,
	TextField,
	TimeField,
} from "@apercura/ui";
import { parseDate, Time } from "@internationalized/date";
import { useTranslations } from "next-intl";
import { SAMPLE_CITIES } from "./fixtures";
import { GallerySection as Section, Specimen } from "./gallery-parts";

/** Buttons and links, text fields, pickers and choices, in each of their states. */
export function GalleryControls() {
	const t = useTranslations("Gallery");
	const tPage = useTranslations("Practitioner");
	return (
		<>
			<Section id="g-buttons" title={t("sections.buttons")}>
				<Specimen label={t("states.default")}>
					<Button intent="stamp">{t("buttons.stamp")}</Button>
					<Button intent="ink">{t("buttons.ink")}</Button>
					<Button intent="quiet">{t("buttons.quiet")}</Button>
					<Button intent="stamp" size="lg">
						{t("buttons.large")}
					</Button>
				</Specimen>
				<Specimen label={t("states.disabled")}>
					<Button intent="stamp" isDisabled>
						{t("buttons.stamp")}
					</Button>
					<Button intent="ink" isDisabled>
						{t("buttons.ink")}
					</Button>
					<Button intent="quiet" isDisabled>
						{t("buttons.quiet")}
					</Button>
				</Specimen>
				<Specimen label={t("states.pending")}>
					<Button intent="stamp" isPending pendingLabel={t("buttons.pendingLabel")}>
						{t("buttons.stamp")}
					</Button>
					<Button intent="ink" isPending pendingLabel={t("buttons.pendingLabel")}>
						{t("buttons.ink")}
					</Button>
				</Specimen>
				<Specimen label={t("buttons.linkButton")}>
					<LinkButton href="#g-buttons" intent="ink">
						{t("buttons.linkButton")}
					</LinkButton>
					<p className="text-body">
						<Link href="#g-buttons">{t("buttons.inlineLink")}</Link>
					</p>
					<p className="text-body">
						<Link href="https://annuaire.sante.fr" externalLabel={tPage("source.label")}>
							{t("buttons.externalLink")}
						</Link>
					</p>
				</Specimen>
			</Section>

			<Section id="g-fields" title={t("sections.fields")}>
				<div className="grid gap-6 md:grid-cols-2">
					<TextField label={t("fields.name")} description={t("fields.nameHint")} />
					<TextField
						label={t("fields.email")}
						type="email"
						defaultValue="exemple.martin@example.fr"
						description={t("fields.emailHint")}
					/>
					<TextField
						label={t("fields.email")}
						type="email"
						defaultValue="exemple.martin@"
						isInvalid
						errorMessage={t("fields.emailError")}
					/>
					<TextField label={t("fields.locked")} defaultValue="10000000009" isDisabled />
					<SearchField
						label={t("fields.search")}
						placeholder={t("fields.searchHint")}
						clearLabel={t("fields.clear")}
					/>
					<SearchField
						label={t("fields.search")}
						defaultValue="Exemple"
						clearLabel={t("fields.clear")}
					/>
				</div>
			</Section>

			<Section id="g-pickers" title={t("sections.pickers")}>
				<div className="grid gap-6 md:grid-cols-2">
					<ComboBox label={t("pickers.city")}>
						{SAMPLE_CITIES.map((city) => (
							<ListBoxItem key={city} id={city}>
								{city}
							</ListBoxItem>
						))}
					</ComboBox>
					<Select label={t("pickers.profession")} placeholder={t("pickers.choose")}>
						{(["gp", "dentist", "midwife", "physio"] as const).map((key) => (
							<ListBoxItem key={key} id={key}>
								{tPage(`professions.${key}`)}
							</ListBoxItem>
						))}
					</Select>
					<DatePicker label={t("pickers.date")} defaultValue={parseDate("1980-05-12")} />
					<DatePicker
						label={t("pickers.date")}
						defaultValue={parseDate("2031-05-12")}
						isInvalid
						errorMessage={t("pickers.dateError")}
					/>
					<TimeField label={t("pickers.time")} defaultValue={new Time(9, 30)} />
					<TimeField label={t("pickers.time")} isDisabled defaultValue={new Time(14, 0)} />
					<OtpField label={t("pickers.otp")} description={t("pickers.otpHint")} />
					<OtpField
						label={t("pickers.otp")}
						defaultValue="4829"
						description={t("pickers.otpHint")}
					/>
					<OtpField
						label={t("pickers.otp")}
						defaultValue="000000"
						isInvalid
						errorMessage={t("pickers.otpError")}
					/>
				</div>
				<Specimen label={t("pickers.calendar")}>
					<Calendar
						aria-label={t("pickers.calendar")}
						defaultValue={parseDate("2026-11-24")}
						minValue={parseDate("2026-11-21")}
						isDateUnavailable={(date) => date.toDate("UTC").getUTCDay() === 0}
					/>
				</Specimen>
			</Section>

			<Section id="g-choices" title={t("sections.choices")}>
				<div className="grid gap-6 md:grid-cols-2">
					<div className="flex flex-col">
						<Checkbox>{t("choices.reminder")}</Checkbox>
						<Checkbox defaultSelected>{t("choices.terms")}</Checkbox>
						<Checkbox isIndeterminate>{t("choices.remindersAll")}</Checkbox>
						<Checkbox isDisabled>{t("choices.reminder")}</Checkbox>
						<Checkbox isInvalid>{t("choices.terms")}</Checkbox>
					</div>
					<div className="flex flex-col">
						<Switch>{t("choices.bookingOpen")}</Switch>
						<Switch defaultSelected>{t("choices.bookingOpen")}</Switch>
						<Switch isDisabled>{t("choices.bookingOpen")}</Switch>
					</div>
					<RadioGroup label={t("choices.visitLabel")} defaultValue="office">
						<Radio value="office">{t("choices.visitInPerson")}</Radio>
						<Radio value="home">{t("choices.visitHome")}</Radio>
						<Radio value="video" isDisabled>
							{t("choices.visitVideo")}
						</Radio>
					</RadioGroup>
					<RadioGroup label={t("choices.visitLabel")} isInvalid errorMessage={t("form.required")}>
						<Radio value="office">{t("choices.visitInPerson")}</Radio>
						<Radio value="home">{t("choices.visitHome")}</Radio>
					</RadioGroup>
				</div>
			</Section>
		</>
	);
}
