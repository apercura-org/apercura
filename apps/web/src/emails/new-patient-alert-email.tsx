import { Link } from "@react-email/components";
import { BookletEmail, EmailParagraph, EmailStamp, EmailTitle, emailColors } from "./booklet-email";

export interface NewPatientAlertEmailProps {
	lang: string;
	preview: string;
	wordmark: string;
	runningHead: string;
	footer: string;
	title: string;
	paragraphs: string[];
	/** The pages found, under what was asked ("Dentist · Lyon (69), within 20 km"). */
	groups?: {
		heading: string;
		pages: { name: string; href: string; facts: string[] }[];
	}[];
	/** The stamped action, with its address printed below for copying. */
	action?: { href: string; label: string; fallback: string };
	notes: string[];
	/** Plain links at the end: the search, and the page that changes or stops the alerts. */
	links?: { href: string; label: string }[];
}

/** Every message of the alerts about new patients. */
export function NewPatientAlertEmail({
	title,
	paragraphs,
	groups = [],
	action,
	notes,
	links = [],
	...frame
}: NewPatientAlertEmailProps) {
	return (
		<BookletEmail {...frame}>
			<EmailTitle>{title}</EmailTitle>
			{paragraphs.map((paragraph) => (
				<EmailParagraph key={paragraph}>{paragraph}</EmailParagraph>
			))}
			{groups.map((group) => [
				<EmailParagraph key={group.heading}>
					<strong>{group.heading}</strong>
				</EmailParagraph>,
				...group.pages.map((page) => (
					<EmailParagraph key={page.href}>
						<Link href={page.href} style={{ color: emailColors.ink, textDecoration: "underline" }}>
							{page.name}
						</Link>
						{page.facts.map((fact) => [<br key={`br-${fact}`} />, fact])}
					</EmailParagraph>
				)),
			])}
			{action ? (
				<>
					<EmailStamp href={action.href}>{action.label}</EmailStamp>
					<EmailParagraph muted>{action.fallback}</EmailParagraph>
					<EmailParagraph muted>
						<Link href={action.href} style={{ color: emailColors.ink, wordBreak: "break-all" }}>
							{action.href}
						</Link>
					</EmailParagraph>
				</>
			) : null}
			{notes.map((note) => (
				<EmailParagraph key={note} muted>
					{note}
				</EmailParagraph>
			))}
			{links.map((link) => (
				<EmailParagraph key={link.href} muted>
					<Link href={link.href} style={{ color: emailColors.ink }}>
						{link.label}
					</Link>
				</EmailParagraph>
			))}
		</BookletEmail>
	);
}
