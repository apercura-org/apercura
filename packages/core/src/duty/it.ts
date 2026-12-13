/**
 * Italy's rotas of pharmacies on duty ("farmacie di turno"). Italy has no national rota: each
 * region or local health authority draws up its own, and a few publish theirs as open data.
 * Apercura reads Friuli Venezia Giulia's (the region's pharmacies, with their duty periods) and the
 * city of Florence's (`packages/etl/src/duty/it-*.ts`), each with its own hours. Every other
 * province has no rota here: its pages of on-duty pharmacies answer 404, and nothing links to them
 * (`DutyMarket.departments`).
 */

/** The rotas' time zone. */
export const IT_DUTY_TIME_ZONE = "Europe/Rome";

/**
 * The rotas Apercura reads, by `RegistrySource.id`, and the provinces (ISTAT's supra-municipal
 * codes, the places' departments) each covers: Udine, Gorizia, Trieste and Pordenone; Florence's
 * metropolitan city (the city of Florence only).
 */
export const IT_DUTY_SOURCES = {
	"it-fvg-farmacie-turno": ["030", "031", "032", "093"],
	"it-firenze-turni-farmacie": ["248"],
} as const;

export type ItDutySourceId = keyof typeof IT_DUTY_SOURCES;
