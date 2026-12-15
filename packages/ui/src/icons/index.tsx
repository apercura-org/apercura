import type { SVGProps } from "react";

/**
 * Authored icon set: 24 px grid, 1.75 stroke, round caps and joins, matching Allo's softened
 * corners. Icons are always decorative (`aria-hidden`):
 * the accessible name comes from the control's text or `aria-label`.
 */
export type IconProps = Omit<SVGProps<SVGSVGElement>, "children">;

function Icon({ children, className, ...props }: IconProps & { children: React.ReactNode }) {
	return (
		<svg
			viewBox="0 0 24 24"
			width="1.25em"
			height="1.25em"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.75}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
			className={className}
			{...props}
		>
			{children}
		</svg>
	);
}

export const SearchIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="10.5" cy="10.5" r="6.5" />
		<path d="M15.5 15.5 20 20" />
	</Icon>
);

export const CloseIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M6 6l12 12M18 6 6 18" />
	</Icon>
);

export const ChevronDownIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m6 9 6 6 6-6" />
	</Icon>
);

export const ChevronLeftIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m15 6-6 6 6 6" />
	</Icon>
);

export const ChevronRightIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m9 6 6 6-6 6" />
	</Icon>
);

export const CalendarIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M4 6h16v14H4zM4 10h16M8 3.5V7M16 3.5V7" />
	</Icon>
);

export const ClockIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12" r="8" />
		<path d="M12 7.5V12l3 2" />
	</Icon>
);

export const CheckIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m5 12.5 4.5 4.5L19 7.5" />
	</Icon>
);

export const MinusIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M6 12h12" />
	</Icon>
);

/** Error mark: an exclamation in a square, so errors never rely on red alone. */
export const AlertIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M4 4h16v16H4zM12 8v5" />
		<path d="M12 16.2v.3" strokeWidth={2.25} />
	</Icon>
);

export const InfoIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12" r="8" />
		<path d="M12 11v5" />
		<path d="M12 8v.3" strokeWidth={2.25} />
	</Icon>
);

export const PhoneIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M5 4h4l1.5 4.5-2.5 1.5a11 11 0 0 0 6 6l1.5-2.5L20 15v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1Z" />
	</Icon>
);

export const PinIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" />
		<circle cx="12" cy="10" r="2.25" />
	</Icon>
);

export const ArrowOutIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M9 5h10v10M19 5 6 18" />
	</Icon>
);

export const BuildingIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M5 20V5h9v15M14 9h5v11M3 20h18M8 8.5h3M8 12h3M8 15.5h3" />
	</Icon>
);

export const GlobeIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12" r="8.5" />
		<path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5Z" />
	</Icon>
);

export const SunIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12" r="3.75" />
		<path d="M12 3v1.75M12 19.25V21M3 12h1.75M19.25 12H21M5.64 5.64l1.24 1.24M17.12 17.12l1.24 1.24M5.64 18.36l1.24-1.24M17.12 6.88l1.24-1.24" />
	</Icon>
);

export const MoonIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M19.5 14.6A7.75 7.75 0 0 1 9.4 4.5a7.75 7.75 0 1 0 10.1 10.1Z" />
	</Icon>
);

export const MonitorIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5" />
		<path d="M9 20h6M12 16v4" />
	</Icon>
);

/*
 * Kinds of care, for the home's specialty tiles: one quiet line drawing per kind, the generic
 * cross for the rest. Drawn on the same grid as the others, server-rendered, no JavaScript.
 */

/** A general practitioner, a doctor: the stethoscope. */
export const StethoscopeIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M5 3.5h2M12 3.5h2M6 3.5v4.75a4 4 0 0 0 8 0V3.5" />
		<path d="M10 12.25v2.25a5 5 0 0 0 10 0v-1.75" />
		<circle cx="20" cy="10.5" r="2.25" />
	</Icon>
);

/** A dentist. */
export const ToothIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M8 3.75c-2.4 0-4 1.9-4 4.4 0 2.6 1.3 3.9 1.8 6.6.5 2.8.9 5.5 2.4 5.5 1.7 0 1.6-4.75 3.8-4.75s2.1 4.75 3.8 4.75c1.5 0 1.9-2.7 2.4-5.5.5-2.7 1.8-4 1.8-6.6 0-2.5-1.6-4.4-4-4.4-1.9 0-2.6 1.1-4 1.1s-2.1-1.1-4-1.1Z" />
	</Icon>
);

/** A midwife, children's care: a baby's face. */
export const BabyIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12.5" r="8" />
		<path d="M12 4.5c-.9 1.6.4 3 1.9 2.3" />
		<path d="M9.75 15.5a3 3 0 0 0 4.5 0" />
		<path d="M9.25 11.5v.25M14.75 11.5v.25" strokeWidth={2.25} />
	</Icon>
);

/** A nurse: the syringe. */
export const SyringeIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m17 3 4 4M19 5l-3.5 3.5M14 5l5 5M16.5 7.5 8 16H5.5v-2.5L14 5" />
		<path d="m3 21 2.5-2.5M10 9.5l1.5 1.5M7.75 11.75l1.5 1.5" />
	</Icon>
);

/** Mental health, neurology: the brain. */
export const BrainIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 5.5a3 3 0 0 0-5.5-1.6A3 3 0 0 0 4 7.6a3.2 3.2 0 0 0-.5 5.2A3.4 3.4 0 0 0 7 18a3 3 0 0 0 5 1.6Z" />
		<path d="M12 5.5a3 3 0 0 1 5.5-1.6A3 3 0 0 1 20 7.6a3.2 3.2 0 0 1 .5 5.2A3.4 3.4 0 0 1 17 18a3 3 0 0 1-5 1.6V5.5" />
		<path d="M8.5 9.5a2 2 0 0 1 2 2M15.5 9.5a2 2 0 0 0-2 2" />
	</Icon>
);

/** Eye care. */
export const EyeIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M2.75 12S6.25 5.75 12 5.75 21.25 12 21.25 12 17.75 18.25 12 18.25 2.75 12 2.75 12Z" />
		<circle cx="12" cy="12" r="3" />
	</Icon>
);

/** The eye, struck through: nothing watches the visitor (the "no tracking" commitment). */
export const EyeOffIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M9.9 6a9.6 9.6 0 0 1 2.1-.25C17.75 5.75 21.25 12 21.25 12a16.4 16.4 0 0 1-2.4 3.1M6.6 7.6C4.1 9.3 2.75 12 2.75 12S6.25 18.25 12 18.25c1.9 0 3.5-.7 4.8-1.6" />
		<path d="M10 10a3 3 0 0 0 4 4.1" />
		<path d="M3.5 3.5l17 17" />
	</Icon>
);

/** The heart and its vessels. */
export const HeartPulseIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M20.2 12.5c.5-.9.8-1.9.8-3A4.75 4.75 0 0 0 12 7.2a4.75 4.75 0 0 0-9 2.3c0 1.1.3 2.1.8 3M5.5 15.5 12 20.5l6.5-5" />
		<path d="M2.5 12.5h5l1.5-2.5 2.5 5 1.5-2.5h8.5" />
	</Icon>
);

/** A pharmacy: the capsule. */
export const PillIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M10.5 20.5a4.6 4.6 0 0 1-6.5-6.5l9.5-9.5a4.6 4.6 0 0 1 6.5 6.5Z" />
		<path d="m8.75 8.75 6.5 6.5" />
	</Icon>
);

/** Any other kind of care: the medical cross in a soft square. */
export const CareIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
		<path d="M12 8v8M8 12h8" />
	</Icon>
);

/*
 * The home's commitments: free, open source, encrypted (or hosted by a certified host), and
 * self-hostable.
 */

export const HeartIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 6.7a4.5 4.5 0 0 1 8 2.8C20 15.4 12 20 12 20Z" />
	</Icon>
);

export const CodeIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m8 7.5-4.5 4.5L8 16.5M16 7.5l4.5 4.5-4.5 4.5M13.5 5l-3 14" />
	</Icon>
);

export const LockIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect x="4.5" y="10.5" width="15" height="10" rx="2" />
		<path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2" />
	</Icon>
);

export const ServerIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect x="3.5" y="4" width="17" height="7" rx="1.75" />
		<rect x="3.5" y="13" width="17" height="7" rx="1.75" />
		<path d="M7.5 7.5h.25M7.5 16.5h.25" strokeWidth={2.25} />
	</Icon>
);

/** A guide: an open book. */
export const BellIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M6 10a6 6 0 0 1 12 0c0 4.5 1.5 6 2 7H4c.5-1 2-2.5 2-7Z" />
		<path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
	</Icon>
);

export const BookIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 6.5C10.2 5 7.6 4.5 4 4.75v13.5c3.6-.25 6.2.25 8 1.75 1.8-1.5 4.4-2 8-1.75V4.75c-3.6-.25-6.2.25-8 1.75Z" />
		<path d="M12 6.5V20" />
	</Icon>
);
