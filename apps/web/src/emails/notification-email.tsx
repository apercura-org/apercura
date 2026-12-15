import { Link } from "@react-email/components";
import { BookletEmail, EmailParagraph, EmailStamp, EmailTitle, emailColors } from "./booklet-email";

export interface NotificationEmailProps {
	lang: string;
	wordmark: string;
	runningHead: string;
	footer: string;
	title: string;
	/** What happened, oldest first: one for a single event, several when an hour brought more. */
	items: { id: string; title: string; body: string }[];
	action: { label: string; url: string };
	/** Why it was sent, and the two ways out of it. */
	reason: string;
	preferences: { label: string; url: string };
	unsubscribe: { label: string; url: string };
}

/** Events of one topic, gathered in one email. */
export function NotificationEmail(props: NotificationEmailProps) {
	const { items, action, preferences, unsubscribe } = props;
	return (
		<BookletEmail
			lang={props.lang}
			preview={items.map((item) => item.body).join(" ")}
			wordmark={props.wordmark}
			runningHead={props.runningHead}
			footer={props.footer}
		>
			<EmailTitle>{props.title}</EmailTitle>
			{items.map((item) => (
				<EmailParagraph key={item.id}>
					{/* A single event's title is already the email's. */}
					{items.length > 1 ? (
						<>
							<strong>{item.title}</strong>
							<br />
						</>
					) : null}
					{item.body}
				</EmailParagraph>
			))}
			<EmailStamp href={action.url}>{action.label}</EmailStamp>
			<EmailParagraph muted>{props.reason}</EmailParagraph>
			{[preferences, unsubscribe].map((link) => (
				<EmailParagraph key={link.url} muted>
					<Link href={link.url} style={{ color: emailColors.ink, textDecoration: "underline" }}>
						{link.label}
					</Link>
				</EmailParagraph>
			))}
		</BookletEmail>
	);
}
