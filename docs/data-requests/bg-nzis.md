# Bulgaria: Ministry of Health and NZIS, an open licence for the public registers of pharmacies, hospitals and outpatient facilities

> Sent 2026-12-03; the Ministry registered it on 2026-12-04 under incoming number 99-00-606, and
> the ЗДОИ deadline runs from that day. Prepared 2026-11-30 for issue #248, completed 2026-12-02
> (#339: the ИАМН register on data.egov.bg). Not legal advice. Tracking: [README](README.md).
> Have a native speaker proofread the Bulgarian text before sending.

| Item              | Value                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipient         | Министерство на здравеопазването (Ministry of Health), for the Национална здравноинформационна система (NZIS), пл. „Света Неделя" № 5, 1000 София (VERIFIED on the Ministry's contact page) |
| Channel           | Email to `delovodstvo@mh.government.bg`, the address the Ministry gives for letters and access-to-information requests (VERIFIED); no contact is printed on opendata.his.bg                 |
| Legal basis       | Закон за достъп до обществена информация (ЗДОИ), chapter three, re-use of public sector information (article numbers UNVERIFIED: not read this session)                                     |
| Response deadline | 14 days under the ЗДОИ re-use chapter (UNVERIFIED); the Directive's fallback is 20 working days (Directive (EU) 2019/1024, art. 4(2))                                                       |
| Redress           | Appeal of a refusal to the administrative court (UNVERIFIED: not read this session)                                                                                                         |
| Language          | Bulgarian, with the English version below                                                                                                                                                   |

## Before sending

- **What is published.** opendata.his.bg, "Публични регистри към Националната здравноинформационна
  система (НЗИС) на Министерство на здравеопазването", lists the public register of hospitals
  (`/hospitals`), of outpatient facilities and hospices (ЛЗИБПХ, `/lzibph`) and of retail pharmacy
  permits (Регистър Аптеки, `/pharmacies`), among others (VERIFIED on 2026-11-30). No licence,
  terms of use or attribution is stated on the site.
- **Personal data.** The records name staff and owners (heads of pharmacies, managers, owners who
  are natural persons). Apercura would **drop those fields** and keep only the facility's name,
  kind, address and public phone; the letter says so.
- **Public sector body: yes.** The Ministry of Health is a central executive authority and NZIS is
  its system; the ЗДОИ re-use chapter covers it (UNVERIFIED as to the article).
- **A second copy on data.egov.bg (licence UNVERIFIED).** The national portal lists a dataset
  "Регистър на лечебните заведения за извънболнична помощ и хосписите", split into one resource
  per region (София-град, Варна, Бургас…). Search-engine copies of the portal attribute it to the
  Изпълнителна агенция „Медицински надзор" (ИАМН, Executive Agency for Medical Supervision), and
  their copies of older regional files of the health inspectorates (РЗИ) say that ИАМН has kept
  the register since 1 April 2019. None of this could be read at the source: data.egov.bg, its
  API and iamn.bg answered `403` on 2026-12-02 (data.egov.bg already did on 2026-11-30). Its
  licence (reportedly CC0), its date and whether it is the register opendata.his.bg shows under
  `/lzibph` are UNVERIFIED. The letter asks.
- **The licence is the issue.** The registers are published as public registers; what is missing
  is a statement that they may be re-used. The letter asks for CC BY 4.0 or an equivalent open licence, not for
  any field the registers do not already publish.

## Писмо (български)

**Относно: Искане за повторно използване на информация: публичните регистри на аптеките,
лечебните заведения за болнична помощ и лечебните заведения за извънболнична помощ в НЗИС (ЗДОИ,
глава трета)**

До Министерство на здравеопазването, Национална здравноинформационна система
пл. „Света Неделя" № 5, 1000 София

Уважаеми дами и господа,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, издава Apercura, безплатен справочник на здравните
заведения с нестопанска цел и с отворен код. Всяка страница съдържа само фактическа информация,
с посочен източник и дата. Няма оценки, реклама или платено класиране. Всяко заведение може да
поеме своята страница, за да я поправи или допълни, или да възрази срещу публикуването ѝ;
възражението се уважава незабавно и записът не се внася повторно.

**Искана информация.** На основание глава трета от Закона за достъп до обществена информация
искаме да използваме повторно следните публични регистри, публикувани на opendata.his.bg:

1. Публичен регистър на разрешенията за търговия на дребно с лекарствени продукти (Регистър
   Аптеки);
2. Публичен регистър на лечебните заведения за болнична помощ;
3. Публичен регистър на лечебните заведения за извънболнична помощ и хосписите.

От всеки запис бихме използвали само наименованието, вида, адреса и публичния телефон на
заведението. Записите съдържат имена на служители и собственици; тези полета не бихме
използвали и не бихме публикували.

На data.egov.bg е публикуван и набор от данни „Регистър на лечебните заведения за извънболнична
помощ и хосписите", разделен по области, който, доколкото разбираме, се води от Изпълнителна
агенция „Медицински надзор". Молим да ни уведомите дали това е същият регистър като публикувания
на opendata.his.bg (ЛЗИБПХ), кой от двата се актуализира и под какви условия за повторно
използване е публикуван наборът на data.egov.bg. Ако за този регистър е компетентна Изпълнителна
агенция „Медицински надзор", молим да препратите искането до нея.

**Лиценз.** Молим за писмено потвърждение, че тези регистри могат да се използват повторно под
лиценза Creative Commons Признание 4.0 (CC BY 4.0) или равностоен отворен лиценз, и за
посочването му на opendata.his.bg. Всяка страница би посочвала „Източник: Министерство на
здравеопазването, НЗИС" и датата на извличане, освен ако желаете друга формулировка. Молим
информацията да се предостави безплатно.

**Защита на данните.** Не бихме обработвали имена на физически лица от регистрите. Когато
наименованието на заведението съдържа име на лице, нашата обработка се основава на законния
интерес (член 6, параграф 1, буква е) от Общия регламент относно защитата на данните): да
помогнем на пациентите да намерят аптека или лечебно заведение. Информираме съгласно член 14
(съобщение на всяка страница и в политиката ни за поверителност) и уважаваме възраженията
съгласно член 21.

Очакваме отговора Ви в законовия срок. При отказ молим да посочите основанията и реда за
обжалване.

Контакт: {{CONTACT_EMAIL}}.

С уважение,

{{PUBLICATION_DIRECTOR}}, от името на {{PUBLISHER_NAME}}

## Letter (English)

**Subject: Request for re-use of information: the NZIS public registers of pharmacies, hospitals
and outpatient facilities (Access to Public Information Act, chapter three)**

To the Ministry of Health, National Health Information System
5 Sveta Nedelya Square, 1000 Sofia

Dear Sir or Madam,

{{PUBLISHER_NAME}}, {{PUBLISHER_ADDRESS}}, publishes Apercura, a free, non-profit and open-source
directory of health facilities. Each page shows factual information only, with its source and
date. There are no ratings, no advertising and no paid ranking. Every facility can claim its page
to correct or complete it, or object to its publication; an objection is honoured at once and the
entry is never imported again.

**Information requested.** Under chapter three of the Access to Public Information Act, we request
to re-use the following public registers published on opendata.his.bg:

1. the public register of retail pharmacy permits (Регистър Аптеки);
2. the public register of hospitals (лечебни заведения за болнична помощ);
3. the public register of outpatient facilities and hospices (ЛЗИБПХ).

From each record we would use only the facility's name, kind, address and public phone. The
records include the names of staff and owners; we would not use or publish those fields.

data.egov.bg also publishes a dataset "Регистър на лечебните заведения за извънболнична помощ и
хосписите", split by region, which we understand to be kept by the Executive Agency for Medical
Supervision. Please tell us whether it is the same register as the one on opendata.his.bg
(ЛЗИБПХ), which of the two is kept up to date, and under which terms of re-use the data.egov.bg
dataset is published. If the Executive Agency for Medical Supervision is competent for this
register, please forward this request to it.

**Licence.** We ask for written confirmation that these registers may be re-used under the Creative
Commons Attribution 4.0 licence (CC BY 4.0) or an equivalent open licence, and for that licence to
be stated on opendata.his.bg. Every page would credit "Source: Ministry of Health, NZIS" with the
extraction date, unless you prefer other wording. We ask that the information be provided free of
charge.

**Data protection.** We would process no names of natural persons from the registers. Where a
facility's name carries a person's name, our processing rests on legitimate interest (Article
6(1)(f) GDPR): helping patients find a pharmacy or a health facility. We inform under Article 14 (a
notice on every page and in our privacy policy), and honour objections under Article 21.

We look forward to your answer within the statutory time limit. If the request is refused, please
state the reasons and the means of redress.

Contact: {{CONTACT_EMAIL}}.

Yours faithfully,

{{PUBLICATION_DIRECTOR}}, for {{PUBLISHER_NAME}}

## Sources (checked 2026-11-30, rechecked 2026-12-02)

- NZIS public registers: <https://opendata.his.bg/> (pharmacies: <https://opendata.his.bg/pharmacies>;
  hospitals: <https://opendata.his.bg/hospitals>; outpatient facilities and hospices:
  <https://opendata.his.bg/lzibph>)
- data.egov.bg, "Регистър на лечебните заведения за извънболнична помощ и хосписите" (`403` from
  here; known only from search-engine copies, UNVERIFIED):
  <https://data.egov.bg/data/view/Регистър%20на%20лечебните%20заведения%20за%20извънболнична%20помощ%20и%20хосписите>
- Ministry of Health, contacts (address, `delovodstvo@mh.government.bg`):
  <https://www.mh.government.bg/bg/kontakti/>
- Закон за достъп до обществена информация (ЗДОИ): not read this session (UNVERIFIED); read it on
  the day before sending, for the re-use articles, the deadline and the redress.
- Directive (EU) 2019/1024: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L1024>
