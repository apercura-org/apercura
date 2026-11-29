"use client";

import {
	Breadcrumb,
	Breadcrumbs,
	Button,
	Dialog,
	DialogTrigger,
	Menu,
	MenuItem,
	MenuTrigger,
	PopoverDialog,
	Sheet,
	SheetTrigger,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	ToastRegion,
	Tooltip,
	TooltipTrigger,
	toastQueue,
} from "@apercura/ui";
import { useTranslations } from "next-intl";
import { ProNav } from "~/components/pro/pro-nav";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { GallerySection as Section, Specimen } from "./gallery-parts";

/** Dialogs, sheets, popovers, menus, tooltips and toasts; breadcrumbs, tabs and the side navigation. */
export function GalleryOverlays() {
	const t = useTranslations("Gallery");
	const tNav = useTranslations("auth.app.nav");
	return (
		<>
			<Section id="g-overlays" title={t("sections.overlays")}>
				<div className="flex flex-wrap gap-3">
					<DialogTrigger>
						<Button intent="ink">{t("overlays.openDialog")}</Button>
						<Dialog
							title={t("overlays.dialogTitle")}
							closeLabel={t("overlays.close")}
							role="alertdialog"
						>
							{({ close }) => (
								<div className="flex flex-col gap-5">
									<p>{t("overlays.dialogBody")}</p>
									<div className="flex flex-wrap justify-end gap-3">
										<Button intent="ink" onPress={close} autoFocus>
											{t("overlays.keep")}
										</Button>
										<Button intent="ink" onPress={close}>
											{t("overlays.confirmCancel")}
										</Button>
									</div>
								</div>
							)}
						</Dialog>
					</DialogTrigger>
					<SheetTrigger>
						<Button intent="ink">{t("overlays.openSheet")}</Button>
						<Sheet title={t("overlays.sheetTitle")} closeLabel={t("overlays.close")}>
							<p>{t("overlays.sheetBody")}</p>
						</Sheet>
					</SheetTrigger>
					<DialogTrigger>
						<Button intent="quiet">{t("overlays.openPopover")}</Button>
						<PopoverDialog aria-label={t("overlays.popoverLabel")}>
							<p>{t("overlays.popoverBody")}</p>
						</PopoverDialog>
					</DialogTrigger>
					<MenuTrigger>
						<Button intent="ink">{t("overlays.openMenu")}</Button>
						<Menu>
							<MenuItem id="share">{t("overlays.menuShare")}</MenuItem>
							<MenuItem id="report">{t("overlays.menuReport")}</MenuItem>
							<MenuItem id="claim">{t("overlays.menuClaim")}</MenuItem>
						</Menu>
					</MenuTrigger>
					<TooltipTrigger>
						<Button intent="quiet">{t("overlays.tooltipTrigger")}</Button>
						<Tooltip>{t("overlays.tooltip")}</Tooltip>
					</TooltipTrigger>
				</div>
				<Specimen label={t("labels.toast")}>
					<Button
						intent="ink"
						onPress={() =>
							toastQueue.add(
								{ title: t("overlays.toastInfoTitle"), description: t("overlays.toastInfoBody") },
								{ timeout: 8000 },
							)
						}
					>
						{t("overlays.toastInfo")}
					</Button>
					<Button
						intent="ink"
						onPress={() =>
							toastQueue.add(
								{
									title: t("overlays.toastBookedTitle"),
									description: t("overlays.toastBookedBody"),
									tone: "booked",
								},
								{ timeout: 8000 },
							)
						}
					>
						{t("overlays.toastBooked")}
					</Button>
					<Button
						intent="ink"
						onPress={() =>
							toastQueue.add({
								title: t("overlays.toastErrorTitle"),
								description: t("overlays.toastErrorBody"),
								tone: "error",
							})
						}
					>
						{t("overlays.toastError")}
					</Button>
				</Specimen>
				<ToastRegion label={t("overlays.toastRegion")} closeLabel={t("overlays.close")} />
			</Section>

			<Section id="g-navigation" title={t("sections.navigation")}>
				<Breadcrumbs label={t("navigation.breadcrumbsLabel")}>
					<Breadcrumb href="#g-navigation">{t("navigation.crumbHome")}</Breadcrumb>
					<Breadcrumb href="#g-navigation">{t("navigation.crumbCity")}</Breadcrumb>
					<Breadcrumb href="#g-navigation">{t("navigation.crumbProfession")}</Breadcrumb>
					<Breadcrumb>{t("navigation.crumbPage")}</Breadcrumb>
				</Breadcrumbs>
				<Tabs aria-label={t("navigation.tabsLabel")}>
					<TabList aria-label={t("navigation.tabsLabel")}>
						<Tab id="info">{t("navigation.tabInfo")}</Tab>
						<Tab id="sites">{t("navigation.tabSites")}</Tab>
						<Tab id="booking">{t("navigation.tabBooking")}</Tab>
					</TabList>
					<TabPanel id="info">{t("navigation.tabInfoBody")}</TabPanel>
					<TabPanel id="sites">{t("navigation.tabSitesBody")}</TabPanel>
					<TabPanel id="booking">{t("navigation.tabBookingBody")}</TabPanel>
				</Tabs>
				<Specimen label={t("navigation.sideNav")}>
					<div className="w-60">
						<ProNav
							label={t("navigation.sideNavLabel")}
							idPrefix="gallery-nav"
							current={PRO_ROUTES.agenda}
							groups={[
								{
									title: t("navigation.sideNavLabel"),
									isHeaderHidden: true,
									items: [
										{ href: PRO_ROUTES.home, label: tNav("home") },
										{ href: PRO_ROUTES.today, label: tNav("today") },
										{ href: PRO_ROUTES.agenda, label: tNav("agenda") },
										{ href: PRO_ROUTES.pageEditor, label: tNav("page") },
										{ href: PRO_ROUTES.security, label: tNav("security") },
									],
								},
								{
									title: tNav("adminSection"),
									items: [{ href: PRO_ROUTES.adminClaims, label: tNav("adminClaims") }],
								},
							]}
						/>
					</div>
				</Specimen>
			</Section>
		</>
	);
}
