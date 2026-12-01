import { BuildingIcon, NextStep, PhoneIcon } from "@apercura/ui";
import { getTranslations } from "next-intl/server";
import { ActionLink, primaryAction } from "~/components/action-link";
import { BookingLauncher } from "~/components/booking/booking-launcher";
import { BOOKING_PANEL_MESSAGES, ClientIsland } from "~/components/client-island";
import { TextLink } from "~/components/text-link";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import type { actionPlan } from "~/lib/practitioner-view";
import { standaloneLink } from "~/lib/rhythm";
import { slotParts, slotTime } from "~/lib/slot-format";
import type { PractitionerPage } from "~/server/queries/practitioner";

const AMELI_URL = "https://annuairesante.ameli.fr/";

/**
 * The page's next step, from its action plan: book (the panel opens in place), call, go through
 * the establishment, or why none of these is possible. Its action is the page's one primary
 * button; a second way (the phone, while booking is open) is a text link.
 */
export async function NextStepCard({
	plan,
	locale,
	booking,
	practitionerId,
	practitionerName,
	institution = false,
}: {
	plan: ReturnType<typeof actionPlan>;
	locale: Locale;
	booking: PractitionerPage["booking"];
	practitionerId: number;
	practitionerName: string;
	/** A Croatian institution's page: its notices speak of the institution, not of a practice. */
	institution?: boolean;
}) {
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const title = tP("action.title");
	// A number taken from a place other than the first one shown says whose it is.
	const callPlace = plan?.kind === "call" && plan.fallback ? plan.site.name : null;
	const callLabel = (phone: { display: string }) =>
		callPlace
			? tP("action.call.labelAt", { place: callPlace, phone: phone.display })
			: tP("action.call.label", { phone: phone.display });
	const call = (phone: { e164: string; display: string }) => (
		<TextLink href={`tel:${phone.e164}`} className={`${standaloneLink} gap-2 self-start tabular`}>
			<PhoneIcon className="me-2 inline size-[1.1em] align-[-0.15em]" />
			{callLabel(phone)}
		</TextLink>
	);

	if (booking.open) {
		const phone = plan?.kind === "call" ? plan.phone : null;
		const callHint = phone
			? callPlace
				? t("action.orCallAt", { place: callPlace, phone: phone.display })
				: t("action.orCall", { phone: phone.display })
			: undefined;
		const next =
			booking.nextFreeAt && booking.timeZone
				? slotParts(Date.parse(booking.nextFreeAt), booking.timeZone, locale)
				: null;
		return (
			<NextStep
				kind="book"
				title={title}
				statement={next ? t("action.bookStatement") : t("action.bookNoSlot")}
				nextSlot={
					next
						? { label: t("action.nextSlot"), value: `${next.dateNoYear}, ${slotTime(next)}` }
						: null
				}
				action={
					// The panel's messages ride with the launcher; the panel itself loads on demand.
					<ClientIsland locale={locale} namespaces={BOOKING_PANEL_MESSAGES}>
						<BookingLauncher
							practitionerId={practitionerId}
							practitionerName={practitionerName}
							label={t("action.bookLabel")}
							callHint={callHint}
							className={primaryAction}
						/>
					</ClientIsland>
				}
				secondary={phone ? call(phone) : null}
			/>
		);
	}
	if (!plan) return null;
	switch (plan.kind) {
		case "call":
			return (
				<NextStep
					kind="call"
					title={title}
					statement={t("action.callNotYetOpen")}
					action={
						<ActionLink href={`tel:${plan.phone.e164}`} icon={<PhoneIcon />}>
							{callLabel(plan.phone)}
						</ActionLink>
					}
				/>
			);
		case "establishment":
			return (
				<NextStep
					kind="establishment"
					title={title}
					statement={tP("action.establishment.statement", {
						establishment: plan.establishment.name,
					})}
					action={
						<ActionLink
							href={getPathname({
								href: {
									pathname: "/etablissement/[slug]",
									params: { slug: plan.establishment.slug },
								},
								locale,
							})}
							icon={<BuildingIcon />}
						>
							{t("action.establishmentLink")}
						</ActionLink>
					}
				/>
			);
		case "locum":
			return (
				<NextStep
					kind="locum"
					title={title}
					isNotice
					statement={tP("action.locum.statement")}
					hint={tP("action.locum.hint")}
				/>
			);
		case "no_phone":
			return (
				<NextStep
					kind="notice"
					title={title}
					isNotice
					statement={institution ? t("croatianFacts.noPhone") : t("action.noPhone")}
					hint={
						// The Ameli directory is French: another market's page has no such pointer.
						marketOf(locale) === "FR"
							? t.rich("action.noPhoneHint", {
									link: (chunks) => (
										<TextLink href={AMELI_URL} tone="muted" externalLabel={tSite("externalLink")}>
											{chunks}
										</TextLink>
									),
								})
							: null
					}
				/>
			);
	}
}
