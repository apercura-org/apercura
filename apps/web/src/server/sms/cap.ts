/** Bounds of SMS_MONTHLY_CAP, shared by the environment, the settings and the database's check. */
export const SMS_CAP = { min: 1, max: 100_000, fallback: 500 } as const;
