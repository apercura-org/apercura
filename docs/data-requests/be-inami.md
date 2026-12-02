# Belgium: INAMI/RIZIV, re-use of the public list of care providers (opt-in only)

> Ready to send. Checked 2026-11-25. Not legal advice. Tracking: [README](README.md).

| Item              | Value                                                                                                                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipient         | Institut national d'assurance maladie-invalidité (INAMI/RIZIV), avenue Galilée 5/01, 1210 Bruxelles; for the attention of the data protection officer                                                                         |
| Channel           | Email to `DPO@riziv-inami.fgov.be` (no open-data contact found); for proof, also by registered post                                                                                                                           |
| Legal basis       | Loi du 4 mai 2016 relative aux données ouvertes et à la réutilisation des informations du secteur public (as amended by the law of 25 December 2023), art. 11; public list, coordinated law of 14 July 1994, art. 218, § 2    |
| Response deadline | 30 days, +15 for complex requests (art. 12)                                                                                                                                                                                   |
| Redress           | Within 30 days, a request for reconsideration to INAMI and, at the same time, for an opinion of the Commission de réutilisation (arts. 13-14); INAMI decides within 15 days of the opinion, then the Conseil d'État (art. 15) |
| Language          | French, with the English version below (a Dutch version may be sent instead; INAMI answers in both)                                                                                                                           |

## Already open: the list of maisons médicales (#333)

INAMI publishes, on its page "Soins dans les maisons médicales"
(<https://www.inami.fgov.be/fr/themes/soins-de-sante-cout-et-remboursement/les-prestations-de-sante-que-vous-rembourse-votre-mutualite/soins-dans-les-maisons-medicales>),
the workbook of every maison médicale paid by the forfait
(<https://www.inami.fgov.be/SiteCollectionDocuments/lijst_liste_medische_huizen_maison_medicale.xlsx>:
INAMI number, name, address, postcode, municipality; no person). Its disclaimer
(<https://www.inami.fgov.be/fr/disclaimer>, checked 2 December 2026) reads: "Sauf mention
contraire, les informations que vous trouvez sur le site web de l'INAMI sont libres de droit. Les
informations peuvent être utilisées gratuitement mais moyennant mention de la source." (Dutch,
<https://www.riziv.fgov.be/nl/disclaimer>: "Tenzij anders wordt aangegeven is de informatie die u
op de RIZIV-site vindt, vrij van rechten. De informatie mag kosteloos maar mits bronvermelding
worden aangewend.") The workbook states no other terms, so `etl:be` reads it without a request and
credits INAMI on every page it gives ([data-import.md](../data-import.md#belgium)). The request
below, for the list of care providers, is a different matter: it concerns people, and the
practitioner search (<https://webappsa.riziv-inami.fgov.be/silverpages/>, checked 2 December 2026)
prints "©INAMI, tous droits réservés", the "mention contraire" the disclaimer reserves, so the
disclaimer does not open it.

## Before sending

- **Public sector body: yes.** INAMI is a federal public institution of social security, a
  "personne morale de droit public qui dépend de l'Etat fédéral" (law of 4 May 2016, art. 2, 1°,
  b; VERIFIED).
- **What is public.** INAMI publishes, "afin de pouvoir choisir librement un dispensateur de
  soins", the names, first names, **professional address(es)** and convention status of every
  provider with an INAMI number, with the number and any suspension (coordinated law of 14 July
  1994, art. 218, § 2, as replaced by the law of 30 May 2026; VERIFIED). No phone. A work address
  appears only if declared in ProSanté.
- **Opt-in only.** The Data Protection Authority's decision 149/2023 (10 November 2023, upheld by
  the Market Court on 8 May 2024) held that a booking platform could not rely on legitimate
  interest to list practitioners who had not signed up (ADR 0002, BE5). ADR 0002 therefore opens
  Belgium with claimed pages only, never listed by default. The letter says so: the data would
  serve to **verify** practitioners who claim their page and to prefill it, and nothing is
  published without the practitioner's own action.
- **Personal data.** The law re-uses personal data only if GDPR-compliant (art. 3, § 3); the
  opt-in limit is what makes the request defensible.

## Lettre (français)

**Objet : Demande de réutilisation de la liste publique des dispensateurs de soins (loi du 4 mai
2016, article 11)**

Institut national d'assurance maladie-invalidité, à l'attention du délégué à la protection des
données
Avenue Galilée 5/01, 1210 Bruxelles

Madame, Monsieur,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publie Apercura, un annuaire gratuit, sans but lucratif
et open source des professionnels de santé. Chaque page ne présente que des informations
factuelles, avec leur source et leur date de mise à jour. Il n'y a ni avis, ni publicité, ni
classement payant.

**En Belgique, aucune page n'est publiée sans l'accord du professionnel.** Conformément à la
décision 149/2023 de l'Autorité de protection des données, un professionnel n'y figure que s'il
crée et vérifie lui-même sa page ; il peut la retirer à tout moment.

**Demande.** En vertu de l'article 11 de la loi du 4 mai 2016, nous demandons à réutiliser les
données suivantes de la liste publiée en application de l'article 218, § 2, de la loi coordonnée du
14 juillet 1994, pour les dispensateurs de soins actifs : nom, prénom, numéro INAMI, profession et
qualification, adresse(s) professionnelle(s) et statut de conventionnement. Nous ne demandons
aucune autre donnée.

**Finalité.** Ces données serviraient uniquement à vérifier l'identité et le droit d'exercer des
professionnels qui revendiquent leur page, et à pré-remplir celle-ci à leur demande. Elles ne
seraient jamais publiées pour un professionnel qui n'a pas lui-même ouvert sa page.

**Format et fréquence.** Un fichier dans un format ouvert (CSV, JSON ou XML) ou une interface, mis
à jour mensuellement.

**Licence.** Nous demandons la licence Creative Commons Attribution 4.0 (CC BY 4.0) ou une licence
ouverte équivalente. Chaque page citerait « Source : INAMI » avec la date d'extraction. Nous
demandons une mise à disposition gratuite ou au coût marginal.

**Protection des données.** Il s'agit de données professionnelles que la loi rend publiques pour le
libre choix du dispensateur de soins. Notre traitement repose sur l'intérêt légitime (article 6,
paragraphe 1, point f, du RGPD), limité à la vérification décrite ci-dessus, et, pour la
publication, sur la demande du professionnel lui-même. Nous informons les professionnels
conformément à l'article 14 (dans notre politique de confidentialité) et respectons toute
opposition au titre de l'article 21. Nous sommes disposés à signer une convention de réutilisation
reprenant ces garanties.

Nous attendons votre réponse dans le délai de trente jours prévu à l'article 12 de la loi du 4 mai
2016. En cas de refus total ou partiel, nous vous prions d'en indiquer les motifs et les voies de
recours.

Contact : {{CONTACT_EMAIL}}.

Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.

{{PUBLICATION_DIRECTOR}}, pour {{PUBLISHER_NAME}}

## Letter (English)

**Subject: Request to re-use the public list of care providers (law of 4 May 2016, article 11)**

National Institute for Health and Disability Insurance, for the attention of the data protection
officer
Avenue Galilée 5/01, 1210 Brussels

Dear Sir or Madam,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura, a free, non-profit and open-source
directory of health practitioners. Each page shows factual information only, with its source and
date. There are no ratings, no advertising and no paid ranking.

**In Belgium, no page is published without the practitioner's consent.** In line with decision
149/2023 of the Data Protection Authority, a practitioner appears only if they create and verify
their own page; they can remove it at any time.

**Request.** Under article 11 of the law of 4 May 2016, we request to re-use the following data of
the list published under article 218, § 2, of the coordinated law of 14 July 1994, for active care
providers: name, first name, INAMI number, profession and qualification, professional address(es)
and convention status. We do not ask for any other data.

**Purpose.** The data would serve only to verify the identity and right to practise of
practitioners who claim their page, and to prefill it at their request. They would never be
published for a practitioner who has not opened their page themselves.

**Format and frequency.** An open-format file (CSV, JSON or XML) or an interface, updated monthly.

**Licence.** We ask for the Creative Commons Attribution 4.0 licence (CC BY 4.0) or an equivalent
open licence. Every page would credit "Source: INAMI" with the extraction date. We ask that the
data be supplied free of charge or at marginal cost.

**Data protection.** The data are professional data the law makes public for the free choice of a
care provider. Our processing rests on legitimate interest (Article 6(1)(f) GDPR), limited to the
verification described above, and, for publication, on the practitioner's own request. We inform
practitioners under Article 14 (in our privacy policy) and honour any objection under Article 21.
We are willing to sign a re-use agreement setting out these safeguards.

We look forward to your answer within the thirty days of article 12 of the law of 4 May 2016. If
the request is refused in whole or in part, please state the reasons and the means of redress.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}

## Sources (checked 2026-11-25)

- Loi du 4 mai 2016 (consolidated, Justel):
  <https://www.ejustice.just.fgov.be/eli/loi/2016/05/04/2016009236/justel>
- Loi coordonnée du 14 juillet 1994, art. 218 (Justel):
  <https://www.ejustice.just.fgov.be/eli/loi/1994/07/14/1994071451/justel>
- INAMI, protection of personal data (DPO): <https://www.inami.fgov.be/fr/protection-de-vos-donnees-a-caractere-personnel>
- INAMI, communicating your contact address:
  <https://www.inami.fgov.be/fr/professionnels/info-pour-tous/communiquer-votre-adresse-de-contact>
- Autorité de protection des données, decision 149/2023:
  <https://www.autoriteprotectiondonnees.be/publications/decision-quant-au-fond-n-149-2023.pdf>
