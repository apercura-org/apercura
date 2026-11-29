"use client";

import { Button } from "@apercura/ui";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useId, useState } from "react";

/**
 * Below 1024 px the practitioner space's navigation and the sign-out button fold under a
 * "Menu" disclosure in the header, so the first screen shows the page itself. A disclosure, not
 * an overlay: the drawer Astryx would open it in is the booking panel's, and sharing it would
 * split the patients' booking bundle.
 */
export function ProMenu({ label, children }: { label: string; children: ReactNode }) {
	const [open, setOpen] = useState(false);
	const pathname = usePathname();
	const id = useId();
	// A link followed: fold the menu again.
	useEffect(() => {
		if (pathname) setOpen(false);
	}, [pathname]);
	return (
		<>
			<Button
				intent="ink"
				className="lg:hidden"
				aria-expanded={open}
				aria-controls={id}
				onPress={() => setOpen((value) => !value)}
			>
				{label}
			</Button>
			<div id={id} hidden={!open} className="basis-full pb-4 lg:hidden">
				{children}
			</div>
		</>
	);
}
