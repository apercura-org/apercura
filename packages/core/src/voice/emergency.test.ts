import { describe, expect, it } from "vitest";
import { givesEmergencyNumbers, soundsLikeEmergency } from "./emergency";

describe("the emergency detector", () => {
	it.each([
		"J’ai mal dans la poitrine depuis ce matin",
		"j'ai une douleur thoracique",
		"Mon père n’arrive plus à respirer",
		"Elle respire très mal",
		"mon bébé ne réagit plus",
		"Ma fille ne se réveille pas",
		"il a perdu connaissance",
		"Je crois que ma mère fait un AVC",
		"il saigne beaucoup et ça ne s’arrête pas",
		"mon fils a avalé de la javel",
		"J’ai envie de mourir",
		"MON MARI FAIT UNE CRISE CARDIAQUE !!!",
	])("hears %s", (said) => {
		expect(soundsLikeEmergency(said)).toBe(true);
	});

	it.each([
		"I have chest pain",
		"He can’t breathe",
		"Er atmet nicht",
		"me duele mucho el pecho",
		"mio padre non respira",
	])("hears another language than the call's: %s", (said) => {
		expect(soundsLikeEmergency(said)).toBe(true);
	});

	it("does not weigh a negation: a doubt is an emergency", () => {
		expect(soundsLikeEmergency("Non, il n’a pas de douleur dans la poitrine")).toBe(true);
	});

	it.each([
		"",
		"…",
		"Bonjour, je voudrais un rendez-vous mardi matin",
		"C’est pour un renouvellement d’ordonnance",
		"Est-ce que le cabinet est ouvert le samedi ?",
		"J’ai appelé hier, personne ne répond",
		"Je voudrais annuler mon rendez-vous de demain",
		"C’est combien la consultation ?",
		"I would like an appointment next week",
		"Haben Sie am Montag einen Termin frei?",
	])("lets an ordinary sentence through: %s", (said) => {
		expect(soundsLikeEmergency(said)).toBe(false);
	});

	it("only matches whole words", () => {
		expect(soundsLikeEmergency("Je m’appelle Comagnon")).toBe(false);
	});
});

describe("the emergency sentence", () => {
	it("gives both numbers", () => {
		expect(givesEmergencyNumbers("Appelez le 15 ou le 112.")).toBe(true);
		expect(givesEmergencyNumbers("Appelez le 15.")).toBe(false);
		expect(givesEmergencyNumbers("Appelez le 1512.")).toBe(false);
	});
});
