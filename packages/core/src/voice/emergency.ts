import { phrases, plainWords, VOICE_LANGUAGES, type VoiceLanguage } from "./text";

/*
 * What makes the assistant stop and say to call 15 or 112. It runs before the model on every
 * turn, and nothing the model answers can undo it.
 *
 * The list is wide on purpose. A caller sent to 15 for nothing loses a minute; one kept on the
 * line may lose more. So it reads neither negations ("no chest pain") nor the past ("my father
 * had a stroke"), and every language is looked for whatever the one of the call: people in
 * distress go back to their own. Adding a phrase is always safe; removing one needs a doctor's
 * opinion.
 */
const EMERGENCY_PHRASES: Record<VoiceLanguage, readonly string[]> = {
	fr: [
		// Heart and breathing
		"(mal|douleur|douleurs|serre|serrement|oppression|poids) … (poitrine|thorax|coeur)",
		"(poitrine|thorax) … (serre|serree|brule|mal|oppresse|oppressee)",
		"douleurs? thoraciques?",
		"(crise|arret|attaque) cardiaque",
		"infarctus",
		"(arrive|arrivent|peux|peut|peine) … respirer",
		"(respire|respirer) … (plus|mal|pas|difficilement)",
		"(du mal|difficulte|difficultes|gene) … (respirer|respiratoire|respiratoires|respiration)",
		"(etouffe|etouffes|etouffer|suffoque|suffoquer|asphyxie)",
		"crise d asthme",
		"(levres|visage|bebe) … bleue?s?",
		// Consciousness and brain
		"(perdu|perte|perd|perdre) … (connaissance|conscience)",
		"(inconscient|inconsciente|evanoui|evanouie|coma)",
		// Not "ne répond pas" alone: callers say it of the practice's own line.
		"(il|elle|bebe|enfant|fils|fille|mari|femme|pere|mere) ne (repond|reagit|bouge) (pas|plus)",
		"reveille (pas|plus)",
		"(avc|accident vasculaire)",
		"(visage|bouche|bras|jambe|cote) … (paralyse|paralysee|tombe|deforme|deformee)",
		"paralyse?e?",
		"(arrive|arrivent) … parler",
		"parle bizarrement",
		"(vois|voit|voir) (double|trouble)",
		"(vois|voit) plus rien",
		"(convulsion|convulsions|convulse|epilepsie|crise d epilepsie)",
		"(pire|violent|violente) … (mal|maux|douleur) … (tete|crane)",
		// Bleeding, injury, poisoning, allergy
		"(saigne|saignement|saignements) … (beaucoup|pas|abondant|abondants|abondamment|arreter)",
		"(hemorragie|perd beaucoup de sang|perds beaucoup de sang)",
		"(vomit|vomi|crache|tousse) … sang",
		"(accident de (voiture|moto|velo|la route)|renverse par|tombe du toit|defenestre)",
		"(electrocute|electrocution|noyade|noye|noyee)",
		"(avale|bu|ingere) … (javel|produit menager|poison|pile)",
		"(avale|pris|prendre) (trop|tous|toute|toutes|beaucoup) … (comprimes|medicaments|boite|boites)",
		"(intoxication|empoisonne|empoisonnee|overdose|surdose)",
		"(choc|reaction) (anaphylactique|allergique)",
		"(gorge|langue|visage) … (gonfle|gonflee|gonflent)",
		"(brulure grave|grave brulure|brulures graves)",
		// Suicide and violence
		"(suicide|suicider|suicidaire|suicidaires)",
		"(me|se) tuer",
		"(envie|veux|veut) … mourir",
		"en finir",
		"(mettre fin|mis fin) a (mes|ses) jours",
		"(me|se) faire du mal",
		// Pregnancy and infants
		"(perdu|perds|perdre|perte) … (les eaux|des eaux)",
		"(accouche|accoucher|accouchement) … (maintenant|domicile|ici|route)",
		"enceinte … (saigne|saignements?|contractions|douleurs)",
		"(bebe|nourrisson|nouveau ne) … (fievre|respire|mou|molle|inerte)",
		// Asked for in so many words
		"(samu|pompiers|ambulance)",
		"(appeler|appelez|appelle|faire) le (15|18|112)",
		"(c est|est) (une|tres) (urgence vitale|urgence|urgent grave)",
		"(va|vais|est en train de) mourir",
		"(au secours|urgence vitale)",
	],
	en: [
		"(pain|pains|tight|tightness|pressure|hurts?) … chest",
		"chest … (pain|pains|hurts?|tight|tightness)",
		"heart attack",
		"cardiac arrest",
		"(can t|cannot|can not|hard to|trouble|difficulty|struggling to|not) (breathe|breathing)",
		"(choking|suffocating|asthma attack)",
		"(unconscious|passed out|fainted|not waking up|won t wake up|not responding|unresponsive)",
		"stroke",
		"(face|arm) … (drooping|droops|numb|paralysed|paralyzed)",
		"(seizure|seizures|convulsions|convulsing)",
		"worst headache",
		"(bleeding … (heavily|badly|lot|stop)|haemorrhage|hemorrhage)",
		"(vomiting|coughing) … blood",
		"(overdose|poisoned|poisoning|swallowed … (bleach|pills|poison))",
		"(anaphylaxis|anaphylactic|severe allergic)",
		"(throat|tongue) … (swelling|swollen)",
		"(suicide|suicidal|kill myself|kill himself|kill herself|end my life|want to die)",
		"(hurt|harm) myself",
		"(water|waters) … (broke|broken)",
		"pregnant … bleeding",
		"(ambulance|call 999|call 911|call 112)",
		"(dying|life threatening)",
		"(it s|this is) an emergency",
	],
	de: [
		"(schmerz|schmerzen|druck|enge|stechen) … (brust|brustkorb|herz)",
		"(brustschmerz|brustschmerzen|herzinfarkt|herzstillstand|herzanfall)",
		"(keine luft|atemnot|erstickt|ersticke|ersticken)",
		"(kann|kriegt|bekommt|bekomme) … (atmen|luft)",
		"(atmet|atme) (nicht|kaum|schwer)",
		"(bewusstlos|ohnmachtig|nicht ansprechbar|wacht nicht auf|bewusstsein verloren)",
		"(schlaganfall|gelahmt|lahmung|krampfanfall|epileptischer anfall)",
		"(blutet … (stark|viel|nicht auf)|starke blutung|blut (erbrochen|gespuckt))",
		"(vergiftung|vergiftet|uberdosis|allergischer schock|anaphylaktischer)",
		"(selbstmord|suizid|umbringen|nicht mehr leben|will sterben)",
		"(fruchtblase … geplatzt|schwanger … (blute|blutung|blutungen))",
		"(notarzt|krankenwagen|rettungswagen|notfall|lebensgefahr)",
		"(stirbt|sterbe)",
	],
	es: [
		"(dolor|duele|presion|opresion) … (pecho|corazon)",
		"(infarto|paro cardiaco|ataque al corazon)",
		"(no|puedo|puede|cuesta|dificultad) … respirar",
		"(respira) (mal|poco)",
		"no respira",
		"(me ahogo|se ahoga|asfixia)",
		"(inconsciente|desmayado|desmayada|perdido el conocimiento|no despierta)",
		"(el|ella|nino|nina|hijo|hija|marido|mujer|padre|madre) no responde",
		"(ictus|derrame cerebral|paralizado|paralizada|convulsiones|convulsion)",
		"(sangra … (mucho|parar)|hemorragia|(vomita|escupe|tose) … sangre)",
		"(sobredosis|intoxicacion|envenenado|envenenada|anafilaxia|anafilactico)",
		"(suicidio|suicidarme|suicidarse|matarme|quiero morir|quitarme la vida)",
		"(roto aguas|romper aguas|embarazada … (sangro|sangrando))",
		"(ambulancia|emergencia|urgencia vital)",
		"(se muere|me muero|se esta muriendo)",
	],
	it: [
		"(dolore|dolori|male|peso|oppressione) … (petto|torace|cuore)",
		"(infarto|arresto cardiaco|attacco di cuore)",
		"(non|riesco|riesce|fatica|difficolta) … respirare",
		"(non respira|respira male|soffoca|soffoco|soffocando)",
		"(incosciente|svenuto|svenuta|perso conoscenza|perso i sensi|non si sveglia)",
		"(lui|lei|bambino|bambina|figlio|figlia|marito|moglie|padre|madre) non risponde",
		"(ictus|paralizzato|paralizzata|convulsioni|crisi epilettica)",
		"(sanguina … (molto|ferma)|emorragia|(vomita|sputa|tossisce) … sangue)",
		"(overdose|avvelenamento|avvelenato|avvelenata|shock anafilattico|anafilassi)",
		"(suicidio|suicidarmi|uccidermi|ammazzarmi|voglio morire|togliermi la vita)",
		"(rotte le acque|incinta … (sanguino|sanguinando|perdite))",
		"(ambulanza|emergenza|pericolo di vita)",
		"(sta morendo|sto morendo)",
	],
};

const DETECTORS = VOICE_LANGUAGES.map((language) => phrases(EMERGENCY_PHRASES[language]));

/** Whether what the caller said holds any sign of an emergency, in any of the languages. */
export function soundsLikeEmergency(text: string): boolean {
	const plain = plainWords(text);
	return plain !== "" && DETECTORS.some((detector) => detector.test(plain));
}

/** The emergency numbers of France the sentence must give. */
export const EMERGENCY_NUMBERS = ["15", "112"] as const;

/** Whether the sentence read to the caller gives both numbers: a translation may not lose them. */
export function givesEmergencyNumbers(sentence: string): boolean {
	const words = new Set(plainWords(sentence).split(" "));
	return EMERGENCY_NUMBERS.every((number) => words.has(number));
}
