/**
 * German hospitals and clinics closed since the reporting day of the directory the import reads
 * (`src/closures.ts`, docs/data-import.md, "Closures"). The directory describes the 31st of
 * December 2024; these sites closed since, or stopped all inpatient care (an outpatient centre on
 * the site is not a hospital), and their pages are removed at the next run.
 *
 * Each entry is keyed by its site's key in the directory (the end of its page's URL), holds the
 * name the directory gives the site, and cites the public statement of its closure: the
 * operator's or an authority's where there is one, else a public broadcaster's or a reputable
 * paper's report. Bündnis Klinikrettung's list of closures and gesundheitsmarkt.de's tracker
 * found most of them; neither is cited alone. The official register of sites (InEK's
 * Krankenhaus-Standortverzeichnis, krankenhausstandorte.de) records each site's end of validity,
 * but its download needs a registered account and is not used.
 *
 * Add an entry with a source and the day the closure took effect, never before: an announced
 * closure is postponed often enough (Bethesda Duisburg). Left out on purpose, checked on 1
 * December 2026: sites that cut departments but keep beds (Altdorf, Geesthacht, Crivitz, Boppard,
 * Herrenberg, Varel), that became another kind of inpatient care (Auerbach's acute care, now a
 * geriatric rehabilitation clinic) or keep a ward until a later date (Schlosspark-Klinik Berlin's
 * psychiatry, until 2027), and closures announced for 31 December 2026 (Marienhospital Oelde,
 * Oberberg Fachklinik Rhein-Jura in Bad Säckingen, KMG Klinikum Wittstock), to add once they
 * happened. An entry the run reports as absent (the directory no longer lists the site) can go.
 */
import type { Closure } from "../../closures";

export const DE_CLOSURES: readonly Closure[] = [
	{
		idScheme: "DE-KHV",
		nationalId: "828731c795",
		name: "Diakoniewerk München-Maxvorstadt",
		town: "München",
		closedOn: "2024-12-31",
		source:
			"https://www.sueddeutsche.de/bayern/insolvenz-diakoniewerk-muenchen-maxvorstadt-stellt-betrieb-ein-dpa.urn-newsml-dpa-com-20090101-241022-930-267205",
		corroboration:
			"https://www.tz.de/muenchen/stadt/hallo-muenchen/muenchen-diakoniewerk-maxvorstadt-bewohner-insolvenz-verwalter-aus-krankenhaus-altenheim-93637643.html",
		note: "Insolvent; the hospital closed at the end of 2024.",
	},
	{
		idScheme: "DE-RHV",
		nationalId: "fe416c8676",
		name: "Geriatrische Rehabilitation Diakoniewerk München-Maxvorstadt",
		town: "München",
		closedOn: "2025-01-31",
		source:
			"https://www.sueddeutsche.de/bayern/insolvenz-diakoniewerk-muenchen-maxvorstadt-stellt-betrieb-ein-dpa.urn-newsml-dpa-com-20090101-241022-930-267205",
		note: "The geriatric rehabilitation closed at the end of January 2025.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "f0444af4b8",
		name: "St. Hubertus-Stift",
		town: "Bedburg",
		closedOn: "2025-01-31",
		source:
			"https://www.rheinische-anzeigenblaetter.de/bergheim/c-nachrichten/klinik-maria-hilf-sieht-sich-gut-vorbereitet_a334838",
		note: "Insolvent hospital of the Klinikverbund Erft, closed at the end of January 2025.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "bef72b2221",
		name: "Niels-Stensen-Kliniken Elisabeth-KrankenhausThuine",
		town: "Thuine",
		closedOn: "2025-02-28",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/insolventes-elisabeth-krankenhaus-thuine-stellt-betrieb-ein-53033",
		corroboration:
			"https://www.noz.de/lokales/freren/artikel/elisabeth-krankenhaus-thuine-so-nahmen-die-mitarbeiter-abschied-48429404",
		note: "Insolvent; the hospital stopped at the end of February 2025, the hospice and care home stay.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "46b76fdec6",
		name: "KMG Klinikum Thueringen Brandenburg – KMG Manniske Klinik Bad Frankenhausen",
		town: "Bad Frankenhausen/Kyffhäuser",
		closedOn: "2025-03-31",
		source:
			"https://kmg-kliniken.de/nachrichten/details/betrieb-der-kmg-manniske-klinik-bad-frankenhausen-ist-eingestellt-kmg-mvz-weiterhin-geoeffnet-schulterchirurgie-sowie-haematologie-onkologie-und-palliativmedizin-neu-in-sondershausen",
		corroboration:
			"https://www.medconweb.de/blog/kliniknews/schliessung-der-kmg-manniske-klinik-bad-frankenhausen-zum-31-maerz-2025/",
		note: "The operator's statement; its outpatient centre (MVZ) stays open.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "b77ee15d0d",
		name: "Helios Klinik Oberwald Grebenhain",
		town: "Grebenhain",
		closedOn: "2025-05-31",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/helios-formt-drei-laender-cluster-und-schliesst-klinik-oberwald-in-grebenhain-53881",
		corroboration:
			"https://www.mydrg.de/myDRG_archives/2025/05/helios-klinik-oberwald-in-grebenhain-stationaere-patientenversorgung-bereits-seit-2024-ausgesetzt.html",
		note: "Closed in May 2025, its care moved to Hünfeld; its outpatient centre stays.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "1a884746fe",
		name: "Helios Klinik Schkeuditz",
		town: "Schkeuditz",
		closedOn: "2025-05-28",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/leere-betten-in-schkeuditz-warum-die-helios-klinik-schliesst-53967",
		corroboration:
			"https://www.skh-altscherbitz.sachsen.de/ueber-uns/pressemitteilungen/pressemitteilung-vom-28-mai-2025/",
		note: "Every ward taken off care on 28 May 2025.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "8f1d8a0773",
		name: "Klinikum Mittelmosel",
		town: "Zell (Mosel)",
		closedOn: "2025-06-30",
		source:
			"https://www.swr.de/swraktuell/rheinland-pfalz/trier/krankenhaus-zell-schliesst-buerger-kaempfen-weiter-100.html",
		note: "Inpatient care moved to Cochem; the outpatient centre (MVZ) stays in Zell.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "b5b94895c4",
		name: "DRK-Klinik Mettlach für Geriatrie und Rehabilitation",
		town: "Mettlach",
		closedOn: "2025-06-30",
		source:
			"https://www.saarbruecker-zeitung.de/saarland/merzig-wadern/mettlach/ex-mitarbeiterin-der-drk-klinik-mettlach-ueber-blitz-kuendigung_aid-130074693",
		note: "Insolvent; closed around the end of June 2025.",
	},
	{
		idScheme: "DE-RHV",
		nationalId: "621ccba979",
		name: "DRK-Klinik Mettlach für Geriatrie und Rehabilitation",
		town: "Mettlach",
		closedOn: "2025-06-30",
		source:
			"https://www.saarbruecker-zeitung.de/saarland/merzig-wadern/mettlach/ex-mitarbeiterin-der-drk-klinik-mettlach-ueber-blitz-kuendigung_aid-130074693",
		note: "The rehabilitation part of the same clinic.",
	},
	{
		idScheme: "DE-RHV",
		nationalId: "d1da9b2a37",
		name: "St. Marien Fachklinik für Rehabilitationsmedizin",
		town: "Bad Soden-Salmünster",
		closedOn: "2025-07-31",
		source:
			"https://www.gnz.de/lokales/main-kinzig-kreis/bad-soden-salmuenster/bad-sodener-klinik-st-marien-wird-geschlossen-UGYCKROKIJFDFIUADETX7ZU6AY.html",
		note: "Its last patients left by the end of July 2025.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "c7e9c7ec35",
		name: "Niels-Stensen-KlinikenKrankenhaus St. Raphael Ostercappeln",
		town: "Ostercappeln",
		closedOn: "2025-07-31",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/klinik-st-raphael-in-ostercappeln-schliesst-endgueltig-54247",
		corroboration:
			"https://www.medconweb.de/blog/kliniknews/niels-stensen-kliniken-schliessen-standort-ostercappeln/",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "02d972650e",
		name: "Paracelsus-Klinik, Standort Schöneck – Paracelsus-Klinik, Standort Adorf",
		town: "Adorf",
		closedOn: "2025-10-31",
		source:
			"https://www.paracelsus-kliniken.de/neuigkeiten-schoeneck/transformation-gestalten-sebastian-schalk-bernimmt-klinikgeschftsfhrung-in-adorf-und-schneck",
		note: "Since October 2025 every inpatient service is in Schöneck; Adorf is an outpatient health centre.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "f802e9b4c0",
		name: "Klinik Dr. Maul",
		town: "Ingolstadt",
		closedOn: "2025-10-31",
		source:
			"https://www.augsburger-allgemeine.de/neuburg/maul-klinik-insolvenz-fuehrt-zur-schliessung-des-ingolstaedter-krankenhauses-112595950",
		corroboration: "https://www.gesundheitsmarkt.de/klinik-dr-maul-insolvenz",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "315d91f437",
		name: "Verbundkrankenhaus Linz-Remagen – Krankenhaus Maria Stern Remagen",
		town: "Remagen",
		closedOn: "2025-11-28",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/insolvenzverfahren-krankenhaus-maria-stern-in-remagen-wird-geschlossen-54890",
		corroboration:
			"https://www.bibliomedmanager.de/news/remagen-maria-stern-krankenhaus-insolvenz-schliessung-2025",
		note: "Its last patients were discharged on 28 November 2025; the outpatient centre stays.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "926e93d639",
		name: "Herz-Zentrum Bodensee",
		town: "Konstanz",
		closedOn: "2025-12-31",
		source:
			"https://www.kma-online.de/aktuelles/klinik-news/detail/keine-uebernahme-des-herz-zentrums-bodensee-betrieb-wird-geschlossen-54899",
		corroboration: "https://www.herz-zentrum-bodensee.de/",
		note: "Insolvent; stopped operating in December 2025 (the operator's site).",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "2014d2474e",
		name: "Krankenhaus Markt Werneck",
		town: "Werneck",
		closedOn: "2025-12-31",
		source:
			"https://revista.de/krankenhaus-st-josef-uebernimmt-medizinische-leistungen-und-mitarbeitende-des-krankenhaus-markt-werneck/",
		note: "Services and staff moved to Krankenhaus St. Josef in Schweinfurt at the turn of the year.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "6e794919a7",
		name: "Haßberg-Kliniken AöR des Landkreises Haßberge Haus Ebern",
		town: "Ebern",
		closedOn: "2025-12-31",
		source:
			"https://www.mainpost.de/hassberge/botevomhassgau/ebern-aus-fuer-das-krankenhaus-ebern-welche-medizinischen-leistungen-werden-dort-aktuell-ueberhaupt-noch-angeboten-110600454",
		note: "Internal medicine moved to Haßfurt.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "201afc59a3",
		name: "Klinikum Westmünsterland – St. Marien-Hospital Vreden",
		town: "Vreden",
		closedOn: "2025-12-31",
		source:
			"https://www.muensterlandzeitung.de/vreden/krankenhaus-umzug-st-marien-hospital-vreden-geschichte-schliessung-ahaus-w1120646-9001842051/",
		note: "Acute care moved to the new hospital in Ahaus in December 2025.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "98bc13bebe",
		name: "Luisenkrankenhaus",
		town: "Düsseldorf",
		closedOn: "2025-12-31",
		source:
			"https://www1.wdr.de/nachrichten/rheinland/luisenkrankenhaus-duesseldorf-schliesst-1-100.html",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "52bf4a4355",
		name: "Paulinenkrankenhaus",
		town: "Bad Bentheim",
		closedOn: "2026-02-05",
		source:
			"https://www.mathias-stiftung.de/fileadmin/co_theme/Default/Media/1_mathias-stiftung.de/Presse/PM_2025/250903_Einstellung_KH-Betrieb_Paulinenkrankenhaus_Bad_Bentheim.pdf",
		corroboration:
			"https://www.ndr.de/nachrichten/niedersachsen/osnabrueck_emsland/bad-bentheim-paulinenkrankenhaus-schliesst-im-februar,aktuellosnabrueck-1172.html",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "4c3aeee980",
		name: "Rotkreuzklinik Würzburg",
		town: "Würzburg",
		closedOn: "2026-03-31",
		source:
			"https://www.mainpost.de/wuerzburg/stadtwuerzburg/wuerzburg-die-rotkreuzklinik-in-wuerzburg-ist-geschlossen-rund-80-mitarbeiter-entlassen-klinikleitung-schweigt-weiter-310326-113844340",
		note: "Its last patient left on 25 March 2026.",
	},
	{
		idScheme: "DE-RHV",
		nationalId: "7712621b87",
		name: "Bayerwald-Klinik",
		town: "Cham",
		closedOn: "2026-04-30",
		source:
			"https://www.mittelbayerische.de/lokales/landkreis-cham/paukenschlag-bayerwald-klinik-in-windischbergerdorf-schliesst-vollstaendig-den-betrieb-20379361",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "d199d5501d",
		name: "Klinik Tettnang",
		town: "Tettnang",
		closedOn: "2026-05-31",
		source:
			"https://www.swr.de/swraktuell/baden-wuerttemberg/friedrichshafen/klinik-tettnang-schliesst-ende-mai-100.html",
		note: "Its outpatient centre (MVZ) stays.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "3085e600a7",
		name: "Wilhelmsburger Krankenhaus Groß-Sand",
		town: "Hamburg",
		closedOn: "2026-06-30",
		source:
			"https://erzbistum-hamburg.de/Krankenhaus-Gross-Sand-stellt-Betrieb-zum-30.-Juni-2026-ein-5020",
		corroboration:
			"https://www.ndr.de/nachrichten/hamburg/krankenhaus-gross-sand-in-wilhelmsburg-wird-endgueltig-geschlossen,grosssand-118.html",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "582a23b484",
		name: "Steinlach-Klinik",
		town: "Mössingen",
		closedOn: "2026-06-30",
		source:
			"https://www.gea.de/neckar-alb/kreis-tuebingen_artikel,-die-m%C3%B6ssinger-steinlach-klinik-schlie%C3%9Ft-ende-juni-_arid,7141177.html",
	},
	{
		idScheme: "DE-RHV",
		nationalId: "800bd5b76d",
		name: "Dietrich Bonhoeffer Klinik",
		town: "Großenkneten",
		closedOn: "2026-06-30",
		source: "https://www.dietrich-bonhoeffer-klinik.de/",
		corroboration:
			"https://www.ndr.de/nachrichten/niedersachsen/oldenburg_ostfriesland/aus-fuer-jugend-suchtklinik-in-ahlhorn-besiegelt,suchtklinik-108.html",
		note: "The operator's site: operations ended on 30 June 2026.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "083cd89b89",
		name: "Helios Rosmann Klinik Breisach",
		town: "Breisach am Rhein",
		closedOn: "2026-06-30",
		source:
			"https://www.badische-zeitung.de/der-krankenhausbetreiber-helios-gibt-das-ende-des-breisacher-rosmann-krankenhauses-bekannt",
		corroboration: "https://www.badische-zeitung.de/breisacher-helios-klinik-legt-sozialplan-vor",
		note: "Its emergency department closed on 31 December 2025, the rest by 30 June 2026.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "9878f14847",
		name: "Theresienkrankenhaus und St. Hedwig-Klinik",
		town: "Mannheim",
		closedOn: "2026-07-01",
		source:
			"https://www.swr.de/swraktuell/baden-wuerttemberg/mannheim/notfallversorgung-mannheim-schliessung-theresienkrankenhaus-100.html",
		corroboration:
			"https://www.wochenblatt-reporter.de/mannheim/c-lokales/bruederklinikum-verlegt-stationaere-versorgung-und-notaufnahme-ins-diako_a799164",
		note: "Inpatient care and the emergency department moved to the Diako site; only dialysis stays.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "f66304b155",
		name: "Kliniken im Naturpark Altmühltal Klinik Kösching",
		town: "Kösching",
		closedOn: "2026-08-01",
		source:
			"https://www.br.de/nachrichten/bayern/notaufnahme-ade-so-veraendert-sich-bayerns-kliniklandschaft,VQlRDe6",
		corroboration:
			"https://www.gesundheitsmarkt.de/gesundheitszentrum-koesching-eichstaetter-kreiskliniken-ambulante-versorgung",
		note: "Now an outpatient health centre; inpatient care moved to Eichstätt.",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "c8971860fe",
		name: "St. Bernhard-Hospital",
		town: "Brake (Unterweser)",
		closedOn: "2026-08-14",
		source:
			"https://www.krankenhaus-brake.de/ein-schwerer-abschied-st-bernhard-hospital-brake-stellt-betrieb-ein/",
		corroboration:
			"https://www.ndr.de/nachrichten/niedersachsen/oldenburg_ostfriesland/brake-st-bernhard-hospital-schliesst-bereits-mitte-august,brake-148.html",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "3663b82816",
		name: "St. Elisabeth-Krankenhaus Salzgitter gemeinützige Gesellschaft mbH Haupstandort",
		town: "Salzgitter",
		closedOn: "2026-09-30",
		source:
			"https://www.ndr.de/nachrichten/niedersachsen/braunschweig_harz_goettingen/st-elisabeth-krankenhaus-in-salzgitter-stellt-betrieb-ein,klinik-144.html",
		corroboration:
			"https://www.gesundheitsmarkt.de/st-elisabeth-krankenhaus-salzgitter-beantragt-insolvenz-eigenverwaltung",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "ea860a4fbc",
		name: "Klinik Dr. Guth",
		town: "Hamburg",
		closedOn: "2026-09-30",
		source:
			"https://www.abendblatt.de/hamburg/altona/article413302531/krankenhaus-hamburg-aus-fuer-klinik-dr-guth-so-emotional-verabschiedet-sich-das-team.html",
	},
	{
		idScheme: "DE-KHV",
		nationalId: "d4f6cac648",
		name: "Krankenhaus Neuenbürg",
		town: "Neuenbürg",
		closedOn: "2026-09-30",
		source:
			"https://www.swr.de/swraktuell/baden-wuerttemberg/karlsruhe/kreistag-enzkreis-entscheidet-schliessung-krankenhaus-neuenbuerg-100.html",
		corroboration:
			"https://www.gesundheitsmarkt.de/krankenhausschliessungen-klinik-verlust-betten-aktuell/",
		note: "Closed by the end of September 2026; its outpatient centre grows.",
	},
];
