/**
 * Spain's rotas of pharmacies on duty ("farmacias de guardia"). Spain has no national rota: each
 * Colegio Oficial de Farmacéuticos draws up its province's, and a few public bodies publish theirs
 * as open data. Apercura reads four (`packages/etl/src/duty/es-*.ts`), each giving its own hours:
 * the city of Madrid, Navarra, the province of Castellón and the city of Zaragoza. Every other
 * province has no rota here: its pages of on-duty pharmacies answer 404, and nothing links to them
 * (`DutyMarket.departments`).
 */

/** The rotas' time zone: every one read is on the peninsula (the Canary Islands have none). */
export const ES_DUTY_TIME_ZONE = "Europe/Madrid";

/** The rotas Apercura reads, by `RegistrySource.id`, and the province (INE code) each covers. */
export const ES_DUTY_SOURCES = {
	"es-madrid-guardias": "28",
	"es-navarra-guardias": "31",
	"es-castellon-guardias": "12",
	"es-zaragoza-guardias": "50",
} as const;

export type EsDutySourceId = keyof typeof ES_DUTY_SOURCES;
