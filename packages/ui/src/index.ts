/**
 * @apercura/ui: the booklet design system.
 *
 * - Server-safe: tokens, the control classes (`buttonClass`, `badgeClass`, `cn`), icons, the logo (BrandLogo, BrandSymbol, BrandLockup), Badge, Notice,
 *   Skeleton, EmptyState, Seal and
 *   the static domain components (FieldRow, FactList, PractitionerHeader, NextStep, Place,
 *   ProvenanceNote, BookletSearch).
 * - Server-safe too: the plain parts of a field (Label, Input, FieldDescription, FieldError).
 * - Client ("use client"): every interactive primitive, built on Astryx with the Apercura
 *   theme (their stylesheets load with them), the form layer (Form, useFieldValidation),
 *   SlotPicker, WeekGrid and MapView.
 */

export {
	BRAND_COLORS,
	BRAND_LOCKUP_WIDTH,
	BRAND_SYMBOL_SIZE,
	type BrandVariant,
	brandLockupWidth,
} from "./brand/geometry";
export { BrandLockup, BrandLogo, type BrandMarkProps, BrandSymbol } from "./brand/logo";
export { ActionButton, type ActionButtonProps } from "./components/action-button";
export { Badge, type BadgeProps } from "./components/badge";
export {
	Breadcrumb,
	type BreadcrumbProps,
	Breadcrumbs,
	type BreadcrumbsProps,
} from "./components/breadcrumbs";
export { Button, type ButtonProps, LinkButton, type LinkButtonProps } from "./components/button";
export { Calendar, type CalendarProps } from "./components/calendar";
export { Card, type CardProps } from "./components/card";
export { Checkbox, type CheckboxProps } from "./components/checkbox";
export { ComboBox, type ComboBoxProps } from "./components/combo-box";
export { DatePicker, type DatePickerProps } from "./components/date-picker";
export { Dialog, DialogTrigger, Sheet, type SheetProps, SheetTrigger } from "./components/dialog";
export { EmptyState, type EmptyStateProps } from "./components/empty-state";
export {
	TextAreaField,
	type TextAreaFieldProps,
	TextField,
	type TextFieldProps,
} from "./components/field";
export { FieldDescription, FieldError, Input, Label } from "./components/field-parts";
export { FileTrigger, type FileTriggerProps } from "./components/file-trigger";
export {
	Form,
	type FormProps,
	useFieldValidation,
	type ValidationBehavior,
	type ValidationResult,
} from "./components/form";
export { Link, type LinkProps, LinkProvider } from "./components/link";
export { ListBox, ListBoxItem } from "./components/list-box";
export { Menu, MenuItem, type MenuProps, MenuTrigger } from "./components/menu";
export {
	MetadataList,
	MetadataListItem,
	type MetadataListItemProps,
	type MetadataListProps,
} from "./components/metadata-list";
export { Notice, type NoticeProps } from "./components/notice";
export { OtpField, type OtpFieldProps } from "./components/otp-field";
export { Popover, PopoverDialog } from "./components/popover";
export { UIProvider, type UIProviderProps } from "./components/provider";
export { Radio, RadioGroup, type RadioGroupProps, type RadioProps } from "./components/radio-group";
export { SearchField, type SearchFieldProps } from "./components/search-field";
export { Select, type SelectProps } from "./components/select";
export {
	Skeleton,
	type SkeletonProps,
	SkeletonText,
	type SkeletonTextProps,
} from "./components/skeleton";
export { Switch, type SwitchProps } from "./components/switch";
export {
	Cell,
	Column,
	type ColumnProps,
	Row,
	Table,
	TableBody,
	TableHeader,
} from "./components/table";
export { Tab, TabList, TabPanel, Tabs } from "./components/tabs";
export { TimeField, type TimeFieldProps } from "./components/time-field";
export {
	type ToastContent,
	ToastRegion,
	type ToastRegionProps,
	toastQueue,
} from "./components/toast";
export {
	Tooltip,
	type TooltipProps,
	TooltipTrigger,
	type TooltipTriggerProps,
} from "./components/tooltip";
export {
	type BadgeTone,
	BUTTON_VARIANT,
	type ButtonIntent,
	type ButtonSize,
	badgeClass,
	buttonClass,
	cn,
} from "./controls";
export {
	BookletSearch,
	type BookletSearchField,
	type BookletSearchProps,
	BookletSelectField,
	type BookletSelectFieldProps,
	type BookletSelectOption,
} from "./domain/booklet-search";
export {
	BookletComboField,
	type BookletComboFieldProps,
	type BookletComboOption,
	type BookletComboSection,
	BookletSearchFrame,
	type BookletSearchFrameProps,
} from "./domain/booklet-search-combo";
export {
	DataTable,
	DataTableBody,
	DataTableCell,
	type DataTableCellProps,
	DataTableHeader,
	DataTableHeaderCell,
	type DataTableProps,
	DataTableRow,
} from "./domain/data-table";
export { type Coordinates, type DirectionsLinks, directionsLinks } from "./domain/directions";
export { DirectionsMenu, type DirectionsMenuProps } from "./domain/directions-menu";
export { Fact, FactList, type FactListProps, type FactProps } from "./domain/fact-list";
export { FieldList, type FieldListProps, FieldRow, type FieldRowProps } from "./domain/field-row";
export { NextStep, type NextStepProps } from "./domain/next-step";
export { Place, type PlaceProps } from "./domain/place";
export {
	type PageStatus,
	PractitionerHeader,
	type PractitionerHeaderProps,
} from "./domain/practitioner-header";
export { ProvenanceNote, type ProvenanceNoteProps } from "./domain/provenance-note";
export { type Slot, type SlotDay, SlotPicker, type SlotPickerProps } from "./domain/slot-picker";
export {
	Stamp,
	StampFoot,
	type StampInk,
	type StampProps,
	StampState,
	stampInkOf,
} from "./domain/stamp";
export {
	WeekGrid,
	type WeekGridDay,
	type WeekGridEntry,
	type WeekGridProps,
	type WeekGridTone,
} from "./domain/week-grid";
export * from "./icons";
export {
	MAP_STRING_KEYS,
	type MapStringKey,
	type MapStrings,
	mapLibreLocale,
} from "./map/map-strings";
export { DEFAULT_MAP_STYLE_URL, themeMapStyle } from "./map/map-style";
export { MapView, type MapViewProps } from "./map/map-view";
export { Seal, type SealProps } from "./seal/seal";
export { type SealSpec, sealSpec } from "./seal/seal-spec";
