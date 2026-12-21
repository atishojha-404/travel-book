# Dates and headings in other languages — design

Roadmap 2, project 17 (idea #9 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-21.

## Why

A book for a Hindi-speaking family, or a French one, should print its own dates and headings in that language.
Today every word the app writes into a book is English: "Tue 5 Nov 2024", "Day 3", "Our trip in numbers",
"Notes from friends", chapter dates, draft captions and the back cover. The person can retype each one, but a
30-day book has well over a hundred of them.

## Goals

- One **Book language** setting per book: English (the default), Hindi, Nepali, French, Spanish,
  German.
- Everything the app itself writes onto a printed page follows it (the full list is under "What follows the
  language").
- Changing the language of a built book rewrites the app's words the person has not changed, in one undo step,
  and keeps every word they have changed.
- A saved look carries the language, so the next trip's book starts in it.

## Non-goals

- Translating the app's screens, buttons, menus, messages, the shared flipbook viewer or the friend-notes form.
- Translating the writing prompts (`src/core/prompts.ts`).
- Hindi-script digits (०१२…): every language prints 0–9.
- Scripts the bundled fonts cannot draw (Tamil, Bengali, Chinese, Arabic, …).
- The fixed labels on travel pieces (`NO.`, `BOARDING PASS`, `FLIGHT`, `SEAT`, `DATE`, `NAME`, `FROM`, `TO`,
  `Greetings from`): they imitate real travel papers, which are printed in English.
- Letting the person type their own word for each heading.

## Anti-goals

- Overwriting a word the person typed or changed, when the language changes.
- A book whose look depends on the browser: the same book and language print the same words everywhere.
- Changing anything but words when the language changes: no page is laid out again, no element moves or resizes.

## Approaches considered

1. **The app's own word lists, one per language** (chosen). Each language is a fixed table of words and small
   functions (dates, plurals, possessives). Every place that writes a date or heading asks the book's language.
   Same output in every browser, testable word for word.
2. **The browser's `Intl` date formatting plus word lists for headings.** Rejected: Chrome, Firefox and Safari
   format some dates differently, and the forms (`5 nov. 2024`, `mié., 14 oct.`) are not the ones a diary wants.
3. **The person types a word for every heading.** Works for any language but is a lot of typing, and the dates
   still need month names. Could come later on top of 1.

## Fonts

Hindi already prints correctly: the handwriting fonts fall back to Kalam for Devanagari on screen
(`src/ui/render/fonts.ts`) and in the PDF (`src/core/pdf/text.ts` shapes it with HarfBuzz). The bundled fonts
have the Western European letters French, Spanish and German need (checked with HarfBuzz: É é À à È è Ê ê
Ç ç Ô ô Û û Î î Ï ï Ë ë Œ œ Ü ü Ö ö Ä ä ß Ñ ñ Á á Í í Ó ó Ú ú ¡ ¿ and the no-break space), and Kalam has the
Hindi full stop `।`. `placeText.ts` folds place names for Kalam and Shadows Into Light because those two lack Latin
Extended-A letters (ł, ő, ž, …), which no word list uses; app words are never folded. No new font is added.

## The setting

- `Book.lang?: 'hi' | 'ne' | 'fr' | 'es' | 'de'`; absent means English.
  `LangId = 'en' | 'hi' | 'ne' | 'fr' | 'es' | 'de'`.
- A file whose `lang` is anything else loads as English (the key is dropped), like other unknown values.
- The Book style panel gets a **Book language** select, under the style choice, with the options
  `English`, `हिन्दी (Hindi)`, `नेपाली (Nepali)`, `Français (French)`, `Español (Spanish)`, `Deutsch (German)`, and the hint
  `Dates and headings the app writes. Words you changed stay as they are.`
- The panel is the only place it is set. A book with no pages yet stores the choice and the first build writes in
  it; a book with pages is rewritten as under "Changing the language".

## Words and formats

All words below are exact. `{n}` is a number in digits, `{name}` a crew member's name, `{place}` a place name,
`{range}` a date range as formatted below.

### Dates

Month and weekday names:

| | en | hi | fr | es | de |
|---|---|---|---|---|---|
| short months | Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec | (the full names) | janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc. | ene feb mar abr may jun jul ago sep oct nov dic | Jan. Feb. März Apr. Mai Juni Juli Aug. Sept. Okt. Nov. Dez. |
| full months | January … December | जनवरी फ़रवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर अक्टूबर नवंबर दिसंबर | janvier février mars avril mai juin juillet août septembre octobre novembre décembre | enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre | Januar Februar März April Mai Juni Juli August September Oktober November Dezember |
| weekdays (Sun first) | Sun Mon Tue Wed Thu Fri Sat | रवि सोम मंगल बुध गुरु शुक्र शनि | dim. lun. mar. mer. jeu. ven. sam. | dom lun mar mié jue vie sáb | So. Mo. Di. Mi. Do. Fr. Sa. |

The day number `{d}` is plain digits, except: French writes the 1st as `1er`; German follows every day number with
a full stop (`5.`).

Formats (examples for 5 or 14 October/November 2024):

| name | en | hi | fr | es | de |
|---|---|---|---|---|---|
| day and month | `5 Nov` | `5 नवंबर` | `5 nov.` | `5 nov` | `5. Nov.` |
| short date | `5 Nov 2024` | `5 नवंबर 2024` | `5 nov. 2024` | `5 nov 2024` | `5. Nov. 2024` |
| day line | `Thu 14 Nov 2024` | `गुरु 14 नवंबर 2024` | `jeu. 14 nov. 2024` | `jue 14 nov 2024` | `Do. 14. Nov. 2024` |
| full date | `5 November 2024` | `5 नवंबर 2024` | `5 novembre 2024` | `5 de noviembre de 2024` | `5. November 2024` |
| range, same month | `5 – 9 November 2024` | `5 – 9 नवंबर 2024` | `5 – 9 novembre 2024` | `5 – 9 de noviembre de 2024` | `5.–9. November 2024` |
| range, same year | `5 Oct – 9 Nov 2024` | `5 अक्टूबर – 9 नवंबर 2024` | `5 oct. – 9 nov. 2024` | `5 oct – 9 nov 2024` | `5. Okt. – 9. Nov. 2024` |
| range, two years | `30 Dec 2026 – 2 Jan 2027` (short date – short date, every language) |
| chapter, same month | `3–5 Nov` | `3–5 नवंबर` | `3–5 nov.` | `3–5 nov` | `3.–5. Nov.` |
| chapter, two months | `30 Oct – 2 Nov` (day and month – day and month, every language) |
| chapter, two years | short date – short date |

These replace today's `shortDate` (`dates.ts`), the day line (`dayLine.ts`), `formatRange` (`layout/diary.ts`),
the chapter range (`layout/chapters.ts`) and every inline `${d} ${MONTHS[m]}`. English output stays exactly as
today.

### Numbers

- Thousands separator, used only in the day line's height: en/hi `,`, fr no-break space (U+00A0), es/de `.`.
- Decimal mark, used in distances under 10 km: en/hi `.`, fr/es/de `,` (`3,4 km`).
- `km` and `m` in every language.

### Words

| key | en | hi | fr | es | de |
|---|---|---|---|---|---|
| day | `Day {n}` | `दिन {n}` | `Jour {n}` | `Día {n}` | `Tag {n}` |
| days (range of days, volumes) | `Days {a}–{b}` | `दिन {a}–{b}` | `Jours {a}–{b}` | `Días {a}–{b}` | `Tage {a}–{b}` |
| one day / many days | `day` / `days` | `दिन` / `दिन` | `jour` / `jours` | `día` / `días` | `Tag` / `Tage` |
| photo | `photo` / `photos` | `फ़ोटो` / `फ़ोटो` | `photo` / `photos` | `foto` / `fotos` | `Foto` / `Fotos` |
| place | `place` / `places` | `जगह` / `जगहें` | `lieu` / `lieux` | `lugar` / `lugares` | `Ort` / `Orte` |
| sunrise | `sunrise` | `सूर्योदय` | `lever du soleil` | `amanecer` | `Sonnenaufgang` |
| sunset | `sunset` | `सूर्यास्त` | `coucher du soleil` | `atardecer` | `Sonnenuntergang` |
| height | ` · up to {h} m` | ` · {h} m तक` | ` · jusqu'à {h} m` | ` · hasta {h} m` | ` · bis {h} m` |
| crew page title | `Who was on this trip` | `इस सफ़र में कौन-कौन था` | `Qui était du voyage` | `Quiénes vinieron al viaje` | `Wer dabei war` |
| crew stamp | `CREW` | `टोली` | `ÉQUIPAGE` | `EL GRUPO` | `CREW` |
| dedication label | `This copy belongs to` | `यह प्रति इनकी है` | `Cet exemplaire appartient à` | `Este ejemplar pertenece a` | `Dieses Exemplar gehört` |
| dedication, whole crew | `This book belongs to the crew` | `यह किताब पूरी टोली की है` | `Ce livre appartient à tout l'équipage` | `Este libro pertenece a todo el grupo` | `Dieses Buch gehört der ganzen Crew` |
| stats title | `Our trip in numbers` | `आँकड़ों में हमारा सफ़र` | `Notre voyage en chiffres` | `Nuestro viaje en cifras` | `Unsere Reise in Zahlen` |
| packing title | `What we packed` | `हमने क्या-क्या पैक किया` | `Dans nos sacs` | `Lo que llevamos` | `Was wir eingepackt haben` |
| moments title | `Best moments` | `सबसे यादगार पल` | `Nos plus beaux moments` | `Los mejores momentos` | `Die schönsten Momente` |
| awards title | `Crew awards` | `टोली के पुरस्कार` | `Les trophées de l'équipage` | `Premios del grupo` | `Crew-Auszeichnungen` |
| map title | `Our route` | `हमारा रास्ता` | `Notre itinéraire` | `Nuestra ruta` | `Unsere Route` |
| stats labels | `Days` `Photos` `Places` `Kilometres` `Crew` | `दिन` `फ़ोटो` `जगहें` `किलोमीटर` `टोली` | `Jours` `Photos` `Lieux` `Kilomètres` `Équipage` | `Días` `Fotos` `Lugares` `Kilómetros` `Grupo` | `Tage` `Fotos` `Orte` `Kilometer` `Crew` |
| stats stamp | `THE END?` | `समाप्त?` | `FIN ?` (no-break space) | `¿FIN?` | `ENDE?` |
| route line | `About {n} km between photo spots` | `फ़ोटो की जगहों के बीच लगभग {n} km` | `Environ {n} km entre les lieux des photos` | `Unos {n} km entre los lugares de las fotos` | `Etwa {n} km zwischen den Fotoorten` |
| north | `N` | `उ` | `N` | `N` | `N` |
| friends heading | `Notes from friends` | `दोस्तों के संदेश` | `Les mots des amis` | `Mensajes de los amigos` | `Grüße von Freunden` |
| copy line | `{name}'s copy` | `{name} की प्रति` | `Exemplaire de {name}` | `Ejemplar de {name}` | `Exemplar von {name}` |
| volume | `Volume {n}` | `खंड {n}` | `Tome {n}` | `Volumen {n}` | `Band {n}` |
| photo missing | `Photo missing` | `फ़ोटो नहीं मिली` | `Photo manquante` | `Falta la foto` | `Foto fehlt` |
| new text | `Dear diary…` | `प्रिय डायरी…` | `Cher journal…` | `Querido diario…` | `Liebes Tagebuch…` |
| new stamp | `VISITED` | `घूम आए` | `VISITÉ` | `VISITADO` | `BESUCHT` |
| QR caption | `Scan to watch` | `देखने के लिए स्कैन करें` | `Scannez pour voir` | `Escanea para ver` | `Zum Ansehen scannen` |

Composite lines keep today's shapes with these words: a draft caption is `{day} · {day and month}` or
`{day} · {sunrise|sunset}`; a day heading `{day} · {place}`; a chapter line `{chapter range} · {n} {days}`; a
friends heading for a day `{friends heading} · {day}`; a volume line `{volume} · {day}` or `{volume} · {days}`;
a Best moments caption `{day} · {short date}`; a stats date card's label is the range.

### Packing list (8 lines, in order)

- en: Passport and tickets · Phone and charger · Camera · Comfortable shoes · Rain jacket · Sunscreen · Snacks for
  the road · Something to read
- hi: पासपोर्ट और टिकट · फ़ोन और चार्जर · कैमरा · आरामदायक जूते · रेनकोट · सनस्क्रीन · रास्ते के लिए नाश्ता · पढ़ने
  के लिए कुछ
- fr: Passeport et billets · Téléphone et chargeur · Appareil photo · Chaussures confortables · Imperméable ·
  Crème solaire · Encas pour la route · Quelque chose à lire
- es: Pasaporte y billetes · Teléfono y cargador · Cámara · Zapatos cómodos · Chubasquero · Protector solar · Algo
  de picar para el camino · Algo para leer
- de: Reisepass und Tickets · Handy und Ladegerät · Kamera · Bequeme Schuhe · Regenjacke · Sonnencreme · Snacks für
  unterwegs · Etwas zum Lesen

### Crew awards (10, in order)

- en: Chief navigator · Snack keeper · Early riser · Photographer in chief · Best travel playlist · Always lost,
  always happy · Bargain hunter · Last one to bed · Map reader · Keeper of the plan
- hi: रास्तों का उस्ताद · नाश्ते का रखवाला · सबसे जल्दी उठने वाला · मुख्य फ़ोटोग्राफ़र · सफ़र की सबसे अच्छी
  प्लेलिस्ट · हमेशा भटके, हमेशा ख़ुश · मोलभाव का उस्ताद · सबसे देर से सोने वाला · नक़्शा पढ़ने वाला · योजना का रखवाला
- fr: Navigateur en chef · Gardien des encas · Lève-tôt · Photographe en chef · Meilleure playlist de voyage ·
  Toujours perdu, toujours heureux · Chasseur de bonnes affaires · Dernier couché · As de la carte · Gardien
  du programme
- es: Navegante jefe · Guardián de los snacks · Madrugador · Fotógrafo oficial · Mejor playlist del viaje ·
  Siempre perdido, siempre feliz · Cazador de gangas · Último en acostarse · Lector de mapas · Guardián del plan
- de: Chefnavigator · Snack-Hüter · Frühaufsteher · Cheffotograf · Beste Reise-Playlist · Immer verirrt, immer
  glücklich · Schnäppchenjäger · Nachteule · Kartenprofi · Hüter des Plans

French, Spanish and German use the masculine form, as everyday speech does for a mixed group, and so do the Hindi
awards and moods (`वाला`, `थका हुआ`); every award and mood is editable.

### Day piece: weather and mood

| | en | hi | fr | es | de |
|---|---|---|---|---|---|
| weather | Sunny · Partly cloudy · Cloudy · Rain · Snow · Windy | धूप · कुछ बादल · बादल · बारिश · बर्फ़ · तेज़ हवा | Ensoleillé · Éclaircies · Nuageux · Pluie · Neige · Du vent | Soleado · Algo nublado · Nublado · Lluvia · Nieve · Viento | Sonnig · Teils bewölkt · Bewölkt · Regen · Schnee · Windig |
| mood | Happy · Loved it · Celebrating · Tired · Worn out · Thoughtful | ख़ुश · बहुत पसंद आया · जश्न का मूड · थका हुआ · थककर चूर · सोच में | Heureux · J'ai adoré · En fête · Fatigué · Épuisé · Pensif | Feliz · Me encantó · De fiesta · Cansado · Agotado · Pensativo | Glücklich · Begeistert · In Feierlaune · Müde · Erschöpft · Nachdenklich |

### Piece sample text

The example text a new piece starts with (before the day's place and date fill it) follows the language:
`Train` (hi `ट्रेन`, fr `Train`, es `Tren`, de `Zug`), `Wish you were here!` (hi `काश तुम यहाँ होते!`,
fr `Dommage que tu ne sois pas là !` with a no-break space, es `¡Ojalá estuvieras aquí!`,
de `Schade, dass du nicht hier bist!`), `Everyone at home` (hi `घर पर सबको`, fr `Toute la famille`,
es `Toda la familia`, de `Alle zu Hause`; the postcard prints it with no label), `Home` (hi `घर`, fr `Maison`, es `Casa`, de `Zuhause`). Codes and
numbers (`KTM`, `YT 671`, `12A`, `042`) stay as they are.

### Back cover

Number words for 1–12 (then digits):

- en: One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve
- hi: एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह
- fr: Un Deux Trois Quatre Cinq Six Sept Huit Neuf Dix Onze Douze
- es: Un Dos Tres Cuatro Cinco Seis Siete Ocho Nueve Diez Once Doce
- de: Ein Zwei Drei Vier Fünf Sechs Sieben Acht Neun Zehn Elf Zwölf

| line | en | hi | fr | es | de |
|---|---|---|---|---|---|
| days | `{N} day(s), {range}.` | `{N} दिन, {range}।` | `{N} jour(s), {range}.` | `{N} día(s), {range}.` | `{N} Tag(e), {range}.` |
| friends | `{N} friends, one trip.` | `{N} दोस्त, एक सफ़र।` | `{N} amis, un voyage.` | `{N} amigos, un viaje.` | `{N} Freunde, eine Reise.` |
| one person | `{name}'s trip.` | `{name} का सफ़र।` | `Le voyage de {name}.` | `El viaje de {name}.` | `{name}s Reise.` (`{name}' Reise.` when the name ends in s, ß, x or z) |
| closing | `Every page is a day we don't want to forget.` | `हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।` | `Chaque page est un jour que nous ne voulons pas oublier.` | `Cada página es un día que no queremos olvidar.` | `Jede Seite ist ein Tag, den wir nicht vergessen wollen.` |
| until | `Until the next trip` | `अगले सफ़र तक` | `Jusqu'au prochain voyage` | `Hasta el próximo viaje` | `Bis zur nächsten Reise` |
| made with | `Made with Travel Book` | `Travel Book से बनाई गई` | `Créé avec Travel Book` | `Hecho con Travel Book` | `Erstellt mit Travel Book` |
| facts | `3 days · 248 photos · 12 places · 86 km` with each language's one/many words |

`{N}` is the number word when 1–12, else digits; "day(s)" picks the one/many word. Apostrophes are the plain
`'` in every language, as English uses today. The spine fallback `Travel Book` is the app's name and stays.

### Nepali (`ne`)

Nepali is written like Hindi (Devanagari, Kalam as the fallback font, full month names, `।` ending sentences,
digits 0–9, `,` thousands and `.` decimal) with its own words. The formats are Hindi's with these names:

- months: जनवरी फेब्रुअरी मार्च अप्रिल मे जुन जुलाई अगस्ट सेप्टेम्बर अक्टोबर नोभेम्बर डिसेम्बर
- weekdays (Sun first): आइत सोम मङ्गल बुध बिही शुक्र शनि
- examples: short date `5 नोभेम्बर 2024`, day line `बिही 14 नोभेम्बर 2024`, chapter `3–5 नोभेम्बर`

| key | ne |
|---|---|
| day / days | `दिन {n}` / `दिन {a}–{b}` |
| one day / many days | `दिन` / `दिन` |
| photo | `फोटो` / `फोटो` |
| place | `ठाउँ` / `ठाउँ` |
| sunrise / sunset | `सूर्योदय` / `सूर्यास्त` |
| height | ` · {h} m सम्म` |
| crew page title | `यो यात्रामा को-को थिए` |
| crew stamp | `टोली` |
| dedication label | `यो प्रति यिनको हो` |
| dedication, whole crew | `यो किताब पूरै टोलीको हो` |
| stats title | `तथ्याङ्कमा हाम्रो यात्रा` |
| packing title | `हामीले के-के बोक्यौँ` |
| moments title | `सबैभन्दा यादगार क्षणहरू` |
| awards title | `टोलीका पुरस्कारहरू` |
| map title | `हाम्रो बाटो` |
| stats labels | `दिन` `फोटो` `ठाउँ` `किलोमिटर` `टोली` |
| stats stamp | `समाप्त?` |
| route line | `फोटो खिचेका ठाउँहरूबीच करिब {n} km` |
| north | `उ` |
| friends heading | `साथीहरूका सन्देश` |
| copy line | `{name}को प्रति` |
| volume | `खण्ड {n}` |
| photo missing | `फोटो भेटिएन` |
| new text | `प्रिय डायरी…` |
| new stamp | `घुमियो` |
| QR caption | `हेर्न स्क्यान गर्नुहोस्` |

- packing list: राहदानी र टिकट · फोन र चार्जर · क्यामेरा · आरामदायी जुत्ता · बर्सादी · सनस्क्रिन · बाटोका लागि
  खाजा · पढ्नका लागि केही
- crew awards: बाटोको उस्ताद · खाजाको जिम्मेवार · सबैभन्दा चाँडो उठ्ने · मुख्य फोटोग्राफर · यात्राको उत्कृष्ट
  प्लेलिस्ट · सधैँ हराउने, सधैँ खुसी · मोलमोलाइको उस्ताद · सबैभन्दा ढिलो सुत्ने · नक्सा पढ्ने · योजनाको जिम्मेवार
- weather: घाम · आंशिक बदली · बदली · वर्षा · हिउँ · हावा चलेको
- mood: खुसी · धेरै मन पर्यो · रमाइलो मुड · थाकेको · लखतरान · विचारमग्न
- piece samples: `रेल`, `तिमी पनि यहाँ भए हुन्थ्यो!`, `घरमा सबैलाई`, `घर`
- number words 1–12: एक दुई तीन चार पाँच छ सात आठ नौ दस एघार बाह्र
- back cover: `{N} दिन, {range}।` · `{N} साथी, एउटा यात्रा।` · one person `{name}को यात्रा।` · closing
  `हरेक पाना हामीले बिर्सन नचाहने एउटा दिन हो।` · until `अर्को यात्रासम्म` · made with `Travel Bookबाट बनाइएको` ·
  facts with the one/many words above

The Nepali possessive `को` joins the name with no space (`रामको प्रति`, `Atishको यात्रा`), and so does `बाट`
(`Travel Bookबाट`). No word uses a joiner
character (U+200D), so the text shapes the same everywhere.

## What follows the language

Written at build: cover dates, day headings, day lines (and height), draft captions (date and sunrise/sunset),
chapter date lines, crew page title and stamp, dedication label and whole-crew line, back cover blurb and lines.
Written by an editor action: special pages (titles, stats labels and date card, stamp, packing lines, awards,
Best moments captions, route line, scale bar, north letter), friend-note headings and undated-note dates, a new
piece's sample text and date, Day details distance, **Add text**, **Add stamp**, the QR caption, "Put place names
in day headings". Written at PDF time: the friend-copy line, the volume line, "Photo missing".

## Changing the language

Every value the app writes records what it said: a key into the word lists plus its arguments (the day number,
the date, the place, the count, …), stored next to the text (on text elements, stamp lines, photo captions and
piece fields — the builder picks the shape). It survives save and load; a damaged one is dropped on read.

When the language changes from A to B, in one operation:

- a value whose text still equals A's rendering of what it said is rewritten as B's rendering;
- a value whose text differs (the person changed it) is left, and what it said is forgotten, so later changes
  leave it alone too;
- values rendered at draw time (weather and mood names, PDF-time lines) simply follow `book.lang`;
- nothing moves, resizes or is laid out again. A longer word may wrap or be shortened with "…" exactly as
  typed text would.

Rebuild layout writes everything in the book's language, as building does. Undo restores the old language and
words together. No version is kept: undo is enough, and nothing typed is lost.

"Put place names in day headings" and the crew stamp refresh (`crew.ts`) recognise the app's own text by what it
said, not by matching English text (today they match `Day N` and `CREW`).

### Books made before this version

Their app-written text records nothing, so changing the language leaves it. A build (and Rebuild layout) marks the
book `book.langReady: true`. When the book has pages and is not marked, the panel shows under the select:
`Pages built before this version keep their headings. Rebuild layout to write them in {language}.`
with `{language}` the option's own name (for example `हिन्दी`).

## Looks

The language is part of a look: `lookOf` reads it, applying a look sets it and rewrites as above, a stored or
file look with an unknown language drops it (see "Calls after the final review" 2).

## Constraints

- English output stays byte-for-byte as today; every existing test that reads English text keeps passing.
- No new dependency, no new font, no `Intl` date or number formatting for printed text.
- Old files load unchanged; files saved with a language load in older app versions as English (unknown key
  ignored).
- The word lists live in one module (`src/core/lang.ts` or a `lang/` folder), one table per language with the
  same keys; a test checks every language has every key.

## Tests

- Per language, the date formats above (including French `1er`, German `5.`, Spanish `de`, a two-year range).
- Plurals and the back cover for 1, 2 and 13 days and crew of 1 and 3; German possessive for `Hans` and `Anna`.
- A Hindi book builds with `दिन 1` headings and Hindi day lines; the PDF trace shows them.
- Changing a built book English → French rewrites an unedited heading to `Jour 1`, keeps an edited one, and is one
  undo step; French → German → English returns the original English text.
- An older book (no recorded keys) shows the rebuild note and is not changed.
- A look carries the language; a file with `lang: 'xx'` loads as English.
- A Nepali book: day line `बिही 14 नोभेम्बर 2024`, back cover for one person `Atishको यात्रा।`, every key
  present.
- e2e: pick Hindi in Book style on a built book; the day heading reads `दिन 1`; undo returns `Day 1`.

## Calls after the builder check

1. Fonts: app words are never folded (see Fonts); a unit test checks every word list's characters are in every
   bundled font (Devanagari against Kalam).
2. The rebuild note keys off a book mark (`langReady`) set by building, not off whether any text records
   something, so an older book that later gets one new recorded piece still shows the note.
3. A day heading with a place records the day and the place as written (already folded for the font, as today).
   "Put place names in day headings" finds headings by their record (a plain day heading or one with a place,
   still unchanged) and records the new heading. A language change re-renders with the stored place.
4. The back-cover blurb is one element with one record. If the person edits any of it, all of it stays as they
   left it. Switching cover design and refilling the back cover write in the book's language and record.
5. Weather and mood are drawn in the book's language: the piece drawing (`pieceParts`) takes the language, in the
   editor, the PDF and the flipbook pictures. Words were chosen to fit the one-line rows (`Algo nublado`).
6. The QR form's caption is pre-filled in the book's language and recorded only when inserted unchanged.
7. Spanish is Spain's (`billetes`, `Chubasquero`), matching the other European languages.
8. German writes a same-month range without spaces (`5.–9. November 2024`), as German usually does; the other
   languages keep today's spaced dash.
9. The word lists were read once by a second reviewer and adjusted; a native speaker should still read them
   before a real book is printed.

## Calls when Nepali was added

1. Nepali dates use the Gregorian calendar the photos carry. Bikram Sambat dates, which many Nepali readers use
   day to day, are out of scope: they need a conversion table, and the trip's photos and other pages count in
   Gregorian days.
2. Digits stay 0–9 in Nepali as in Hindi, even though Nepali print uses Devanagari digits more often.
3. Nepali words were written for this spec and later had a second read (known-issues, 2026-12-21): a count drops
   `हरू` after a number as Nepali usually does (`12 ठाउँ`, like `248 फोटो`), the weather words use the forecast
   terms (`आंशिक बदली`, `बदली`, `वर्षा`), the postcard sample reads `तिमी पनि यहाँ भए हुन्थ्यो!`, and `बाट` joins
   `Travel Book` as `को` joins a name. A native speaker should still read them before a real book is printed.

## Calls after the final review

1. The rebuild note shows only when the chosen language is not English: an older English book has nothing to
   rewrite, and Rebuild layout would replace its edited pages for nothing.
2. A look always records its language, English included. A look saved before this version has none, and applying
   it keeps the book's language instead of switching it to English.
3. The editor's missing-photo box shows the same words as the PDF.

## Left to the builder

- How the recorded "what it said" is shaped and stored per element kind.
- Module layout of the word lists and formatters.
- Where in the panel the select sits, within "under the style choice".
