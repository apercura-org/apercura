/**
 * Web Push in the browser, for the practitioner space's "this device" settings. Nothing here runs
 * on load but `pushState()`, which only reads: the permission is asked, and the service worker
 * registered, by `turnPushOn()`, from a click.
 */
import { PRO_SERVICE_WORKER_PATH, PRO_SERVICE_WORKER_SCOPE } from "./pro-service-worker";

export type PushState =
	/** Can be turned on; `fingerprint` identifies this browser when it already is subscribed. */
	| { kind: "available"; fingerprint: string | null }
	/** The person refused: only the browser's own settings can undo it. */
	| { kind: "blocked" }
	/** iPhone or iPad, in the browser: possible once the site is on the Home Screen. */
	| { kind: "ios" }
	| { kind: "unsupported" };

export interface PushKeys {
	endpoint: string;
	keys: { p256dh: string; auth: string };
}

function base64url(bytes: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}

/** The same digest as the server's `endpointFingerprint`: the endpoint itself stays here. */
async function fingerprintOf(endpoint: string): Promise<string> {
	return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
}

/** iPadOS presents itself as a Mac, but a Mac has no touch screen. */
function isAppleTouchDevice(): boolean {
	return (
		/\b(?:iPhone|iPad|iPod)\b/.test(navigator.userAgent) ||
		(/\bMacintosh\b/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
	);
}

const registration = () => navigator.serviceWorker.getRegistration(PRO_SERVICE_WORKER_SCOPE);

async function currentSubscription(): Promise<PushSubscription | null> {
	return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

/** What this browser can do, without asking anything. */
export async function pushState(): Promise<PushState> {
	if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
		return { kind: isAppleTouchDevice() ? "ios" : "unsupported" };
	}
	if (Notification.permission === "denied") return { kind: "blocked" };
	const subscription = await currentSubscription();
	return {
		kind: "available",
		fingerprint: subscription ? await fingerprintOf(subscription.endpoint) : null,
	};
}

/** A worker just registered is not ready to subscribe until it is active. */
async function activated(worker: ServiceWorkerRegistration): Promise<void> {
	const starting = worker.installing ?? worker.waiting;
	if (worker.active || !starting) return;
	await new Promise<void>((resolve, reject) => {
		starting.addEventListener("statechange", () => {
			if (starting.state === "activated") resolve();
			if (starting.state === "redundant") reject(new Error("The service worker did not start"));
		});
	});
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
	const key = subscription.options.applicationServerKey;
	return key !== null && base64url(key) === publicKey;
}

/**
 * Asks for the permission (so: from a click only) and subscribes. Null when the person did not
 * give it.
 */
export async function turnPushOn(publicKey: string): Promise<PushKeys | null> {
	if ((await Notification.requestPermission()) !== "granted") return null;
	const worker = await navigator.serviceWorker.register(PRO_SERVICE_WORKER_PATH, {
		scope: PRO_SERVICE_WORKER_SCOPE,
	});
	await activated(worker);
	const existing = await worker.pushManager.getSubscription();
	// Subscribed with a key the server no longer has: no message would ever be accepted.
	if (existing && !sameKey(existing, publicKey)) await existing.unsubscribe();
	const subscription = await worker.pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: publicKey,
	});
	const { endpoint, keys } = subscription.toJSON();
	if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("Incomplete subscription");
	return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** Ends the subscription in the browser and removes its service worker. */
export async function turnPushOff(): Promise<void> {
	await (await currentSubscription())?.unsubscribe();
	await (await registration())?.unregister();
}
