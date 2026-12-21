// The words the app writes into a book, one table per language with the same keys. Data only: the rules that put
// them together (French 1er, German day full stop, Spanish "de", plurals, possessives, number marks) live in
// format.ts and say.ts. `{n}`, `{a}`, `{b}`, `{h}`, `{name}`, `{N}`, `{unit}` and `{range}` are filled in there.

export type LangId = 'en' | 'hi' | 'ne' | 'fr' | 'es' | 'de'

export const LANGS: readonly LangId[] = ['en', 'hi', 'ne', 'fr', 'es', 'de']

/** The Book language select's options. */
export const LANG_LABEL: Record<LangId, string> = {
  en: 'English', hi: 'हिन्दी (Hindi)', ne: 'नेपाली (Nepali)', fr: 'Français (French)', es: 'Español (Spanish)', de: 'Deutsch (German)',
}

/** The option's own name before the bracket, as the rebuild note names it. */
export const LANG_NAME: Record<LangId, string> = {
  en: 'English', hi: 'हिन्दी', ne: 'नेपाली', fr: 'Français', es: 'Español', de: 'Deutsch',
}

/** A book's language: absent is English. */
export const langOf = (book: { lang?: LangId }): LangId => book.lang ?? 'en'

export type SpecialKind = 'stats' | 'packing' | 'moments' | 'awards' | 'map'
export type StatKind = 'days' | 'photos' | 'places' | 'km' | 'crew'
export type SampleKind = 'train' | 'wish' | 'everyone' | 'home'

export interface Words {
  /** Full month names, January first. */
  months: string[]
  /** Short month names (Hindi and Nepali use the full names). */
  shortMonths: string[]
  /** Short weekday names, Sunday first. */
  weekdays: string[]
  /** Number words for 1–12, as the back cover's first word. */
  numbers: string[]
  /** One day number: `Day {n}`. */
  day: string
  /** A range of days: `Days {a}–{b}`. */
  days: string
  dayOne: string
  dayMany: string
  photoOne: string
  photoMany: string
  placeOne: string
  placeMany: string
  sunrise: string
  sunset: string
  /** The day line's height, after the date: ` · up to {h} m`. */
  height: string
  crewTitle: string
  crewStamp: string
  dedicationLabel: string
  dedicationCrew: string
  specialTitle: Record<SpecialKind, string>
  statLabel: Record<StatKind, string>
  statsStamp: string
  routeLine: string
  north: string
  friendsHeading: string
  copyLine: string
  volume: string
  photoMissing: string
  newText: string
  newStamp: string
  qrCaption: string
  /** The packing list, 8 lines in order. */
  packing: string[]
  /** The crew awards, 10 in order. */
  awards: string[]
  /** Weather names keyed by the WEATHER ids in pieces.ts. */
  weather: Record<string, string>
  /** Mood names keyed by the MOOD ids in pieces.ts. */
  mood: Record<string, string>
  /** A new piece's sample text. */
  sample: Record<SampleKind, string>
  /** Back cover: the days sentence, `{N}` the count and `{unit}` the one/many day word. */
  backDays: string
  backFriends: string
  /** Back cover, one person: `{name}'s trip.` */
  backOne: string
  closing: string
  until: string
  madeWith: string
}

export const WORDS: Record<LangId, Words> = {
  en: {
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    shortMonths: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    numbers: ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'],
    day: 'Day {n}',
    days: 'Days {a}–{b}',
    dayOne: 'day', dayMany: 'days',
    photoOne: 'photo', photoMany: 'photos',
    placeOne: 'place', placeMany: 'places',
    sunrise: 'sunrise', sunset: 'sunset',
    height: ' · up to {h} m',
    crewTitle: 'Who was on this trip',
    crewStamp: 'CREW',
    dedicationLabel: 'This copy belongs to',
    dedicationCrew: 'This book belongs to the crew',
    specialTitle: { stats: 'Our trip in numbers', packing: 'What we packed', moments: 'Best moments', awards: 'Crew awards', map: 'Our route' },
    statLabel: { days: 'Days', photos: 'Photos', places: 'Places', km: 'Kilometres', crew: 'Crew' },
    statsStamp: 'THE END?',
    routeLine: 'About {n} km between photo spots',
    north: 'N',
    friendsHeading: 'Notes from friends',
    copyLine: "{name}'s copy",
    volume: 'Volume {n}',
    photoMissing: 'Photo missing',
    newText: 'Dear diary…',
    newStamp: 'VISITED',
    qrCaption: 'Scan to watch',
    packing: [
      'Passport and tickets', 'Phone and charger', 'Camera', 'Comfortable shoes', 'Rain jacket', 'Sunscreen',
      'Snacks for the road', 'Something to read',
    ],
    awards: [
      'Chief navigator', 'Snack keeper', 'Early riser', 'Photographer in chief', 'Best travel playlist',
      'Always lost, always happy', 'Bargain hunter', 'Last one to bed', 'Map reader', 'Keeper of the plan',
    ],
    weather: { sunny: 'Sunny', partly: 'Partly cloudy', cloudy: 'Cloudy', rain: 'Rain', snow: 'Snow', windy: 'Windy' },
    mood: { happy: 'Happy', loved: 'Loved it', party: 'Celebrating', tired: 'Tired', exhausted: 'Worn out', thoughtful: 'Thoughtful' },
    sample: { train: 'Train', wish: 'Wish you were here!', everyone: 'Everyone at home', home: 'Home' },
    backDays: '{N} {unit}, {range}.',
    backFriends: '{N} friends, one trip.',
    backOne: "{name}'s trip.",
    closing: "Every page is a day we don't want to forget.",
    until: 'Until the next trip',
    madeWith: 'Made with Travel Book',
  },
  hi: {
    months: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
    shortMonths: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
    weekdays: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
    numbers: ['एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह'],
    day: 'दिन {n}',
    days: 'दिन {a}–{b}',
    dayOne: 'दिन', dayMany: 'दिन',
    photoOne: 'फ़ोटो', photoMany: 'फ़ोटो',
    placeOne: 'जगह', placeMany: 'जगहें',
    sunrise: 'सूर्योदय', sunset: 'सूर्यास्त',
    height: ' · {h} m तक',
    crewTitle: 'इस सफ़र में कौन-कौन था',
    crewStamp: 'टोली',
    dedicationLabel: 'यह प्रति इनकी है',
    dedicationCrew: 'यह किताब पूरी टोली की है',
    specialTitle: { stats: 'आँकड़ों में हमारा सफ़र', packing: 'हमने क्या-क्या पैक किया', moments: 'सबसे यादगार पल', awards: 'टोली के पुरस्कार', map: 'हमारा रास्ता' },
    statLabel: { days: 'दिन', photos: 'फ़ोटो', places: 'जगहें', km: 'किलोमीटर', crew: 'टोली' },
    statsStamp: 'समाप्त?',
    routeLine: 'फ़ोटो की जगहों के बीच लगभग {n} km',
    north: 'उ',
    friendsHeading: 'दोस्तों के संदेश',
    copyLine: '{name} की प्रति',
    volume: 'खंड {n}',
    photoMissing: 'फ़ोटो नहीं मिली',
    newText: 'प्रिय डायरी…',
    newStamp: 'घूम आए',
    qrCaption: 'देखने के लिए स्कैन करें',
    packing: [
      'पासपोर्ट और टिकट', 'फ़ोन और चार्जर', 'कैमरा', 'आरामदायक जूते', 'रेनकोट', 'सनस्क्रीन',
      'रास्ते के लिए नाश्ता', 'पढ़ने के लिए कुछ',
    ],
    awards: [
      'रास्तों का उस्ताद', 'नाश्ते का रखवाला', 'सबसे जल्दी उठने वाला', 'मुख्य फ़ोटोग्राफ़र', 'सफ़र की सबसे अच्छी प्लेलिस्ट',
      'हमेशा भटके, हमेशा ख़ुश', 'मोलभाव का उस्ताद', 'सबसे देर से सोने वाला', 'नक़्शा पढ़ने वाला', 'योजना का रखवाला',
    ],
    weather: { sunny: 'धूप', partly: 'कुछ बादल', cloudy: 'बादल', rain: 'बारिश', snow: 'बर्फ़', windy: 'तेज़ हवा' },
    mood: { happy: 'ख़ुश', loved: 'बहुत पसंद आया', party: 'जश्न का मूड', tired: 'थका हुआ', exhausted: 'थककर चूर', thoughtful: 'सोच में' },
    sample: { train: 'ट्रेन', wish: 'काश तुम यहाँ होते!', everyone: 'घर पर सबको', home: 'घर' },
    backDays: '{N} {unit}, {range}।',
    backFriends: '{N} दोस्त, एक सफ़र।',
    backOne: '{name} का सफ़र।',
    closing: 'हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।',
    until: 'अगले सफ़र तक',
    madeWith: 'Travel Book से बनाई गई',
  },
  ne: {
    months: ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'],
    shortMonths: ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'],
    weekdays: ['आइत', 'सोम', 'मङ्गल', 'बुध', 'बिही', 'शुक्र', 'शनि'],
    numbers: ['एक', 'दुई', 'तीन', 'चार', 'पाँच', 'छ', 'सात', 'आठ', 'नौ', 'दस', 'एघार', 'बाह्र'],
    day: 'दिन {n}',
    days: 'दिन {a}–{b}',
    dayOne: 'दिन', dayMany: 'दिन',
    photoOne: 'फोटो', photoMany: 'फोटो',
    placeOne: 'ठाउँ', placeMany: 'ठाउँ',
    sunrise: 'सूर्योदय', sunset: 'सूर्यास्त',
    height: ' · {h} m सम्म',
    crewTitle: 'यो यात्रामा को-को थिए',
    crewStamp: 'टोली',
    dedicationLabel: 'यो प्रति यिनको हो',
    dedicationCrew: 'यो किताब पूरै टोलीको हो',
    specialTitle: { stats: 'तथ्याङ्कमा हाम्रो यात्रा', packing: 'हामीले के-के बोक्यौँ', moments: 'सबैभन्दा यादगार क्षणहरू', awards: 'टोलीका पुरस्कारहरू', map: 'हाम्रो बाटो' },
    statLabel: { days: 'दिन', photos: 'फोटो', places: 'ठाउँ', km: 'किलोमिटर', crew: 'टोली' },
    statsStamp: 'समाप्त?',
    routeLine: 'फोटो खिचेका ठाउँहरूबीच करिब {n} km',
    north: 'उ',
    friendsHeading: 'साथीहरूका सन्देश',
    copyLine: '{name}को प्रति',
    volume: 'खण्ड {n}',
    photoMissing: 'फोटो भेटिएन',
    newText: 'प्रिय डायरी…',
    newStamp: 'घुमियो',
    qrCaption: 'हेर्न स्क्यान गर्नुहोस्',
    packing: [
      'राहदानी र टिकट', 'फोन र चार्जर', 'क्यामेरा', 'आरामदायी जुत्ता', 'बर्सादी', 'सनस्क्रिन',
      'बाटोका लागि खाजा', 'पढ्नका लागि केही',
    ],
    awards: [
      'बाटोको उस्ताद', 'खाजाको जिम्मेवार', 'सबैभन्दा चाँडो उठ्ने', 'मुख्य फोटोग्राफर', 'यात्राको उत्कृष्ट प्लेलिस्ट',
      'सधैँ हराउने, सधैँ खुसी', 'मोलमोलाइको उस्ताद', 'सबैभन्दा ढिलो सुत्ने', 'नक्सा पढ्ने', 'योजनाको जिम्मेवार',
    ],
    weather: { sunny: 'घाम', partly: 'आंशिक बदली', cloudy: 'बदली', rain: 'वर्षा', snow: 'हिउँ', windy: 'हावा चलेको' },
    mood: { happy: 'खुसी', loved: 'धेरै मन पर्यो', party: 'रमाइलो मुड', tired: 'थाकेको', exhausted: 'लखतरान', thoughtful: 'विचारमग्न' },
    sample: { train: 'रेल', wish: 'तिमी पनि यहाँ भए हुन्थ्यो!', everyone: 'घरमा सबैलाई', home: 'घर' },
    backDays: '{N} {unit}, {range}।',
    backFriends: '{N} साथी, एउटा यात्रा।',
    backOne: '{name}को यात्रा।',
    closing: 'हरेक पाना हामीले बिर्सन नचाहने एउटा दिन हो।',
    until: 'अर्को यात्रासम्म',
    madeWith: 'Travel Bookबाट बनाइएको',
  },
  fr: {
    months: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    shortMonths: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    weekdays: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    numbers: ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix', 'Onze', 'Douze'],
    day: 'Jour {n}',
    days: 'Jours {a}–{b}',
    dayOne: 'jour', dayMany: 'jours',
    photoOne: 'photo', photoMany: 'photos',
    placeOne: 'lieu', placeMany: 'lieux',
    sunrise: 'lever du soleil', sunset: 'coucher du soleil',
    height: " · jusqu'à {h} m",
    crewTitle: 'Qui était du voyage',
    crewStamp: 'ÉQUIPAGE',
    dedicationLabel: 'Cet exemplaire appartient à',
    dedicationCrew: "Ce livre appartient à tout l'équipage",
    specialTitle: { stats: 'Notre voyage en chiffres', packing: 'Dans nos sacs', moments: 'Nos plus beaux moments', awards: "Les trophées de l'équipage", map: 'Notre itinéraire' },
    statLabel: { days: 'Jours', photos: 'Photos', places: 'Lieux', km: 'Kilomètres', crew: 'Équipage' },
    statsStamp: 'FIN\u00a0?',
    routeLine: 'Environ {n} km entre les lieux des photos',
    north: 'N',
    friendsHeading: 'Les mots des amis',
    copyLine: 'Exemplaire de {name}',
    volume: 'Tome {n}',
    photoMissing: 'Photo manquante',
    newText: 'Cher journal…',
    newStamp: 'VISITÉ',
    qrCaption: 'Scannez pour voir',
    packing: [
      'Passeport et billets', 'Téléphone et chargeur', 'Appareil photo', 'Chaussures confortables', 'Imperméable',
      'Crème solaire', 'Encas pour la route', 'Quelque chose à lire',
    ],
    awards: [
      'Navigateur en chef', 'Gardien des encas', 'Lève-tôt', 'Photographe en chef', 'Meilleure playlist de voyage',
      'Toujours perdu, toujours heureux', 'Chasseur de bonnes affaires', 'Dernier couché', 'As de la carte', 'Gardien du programme',
    ],
    weather: { sunny: 'Ensoleillé', partly: 'Éclaircies', cloudy: 'Nuageux', rain: 'Pluie', snow: 'Neige', windy: 'Du vent' },
    mood: { happy: 'Heureux', loved: "J'ai adoré", party: 'En fête', tired: 'Fatigué', exhausted: 'Épuisé', thoughtful: 'Pensif' },
    sample: { train: 'Train', wish: 'Dommage que tu ne sois pas là\u00a0!', everyone: 'Toute la famille', home: 'Maison' },
    backDays: '{N} {unit}, {range}.',
    backFriends: '{N} amis, un voyage.',
    backOne: 'Le voyage de {name}.',
    closing: 'Chaque page est un jour que nous ne voulons pas oublier.',
    until: "Jusqu'au prochain voyage",
    madeWith: 'Créé avec Travel Book',
  },
  es: {
    months: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    shortMonths: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
    weekdays: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
    numbers: ['Un', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve', 'Diez', 'Once', 'Doce'],
    day: 'Día {n}',
    days: 'Días {a}–{b}',
    dayOne: 'día', dayMany: 'días',
    photoOne: 'foto', photoMany: 'fotos',
    placeOne: 'lugar', placeMany: 'lugares',
    sunrise: 'amanecer', sunset: 'atardecer',
    height: ' · hasta {h} m',
    crewTitle: 'Quiénes vinieron al viaje',
    crewStamp: 'EL GRUPO',
    dedicationLabel: 'Este ejemplar pertenece a',
    dedicationCrew: 'Este libro pertenece a todo el grupo',
    specialTitle: { stats: 'Nuestro viaje en cifras', packing: 'Lo que llevamos', moments: 'Los mejores momentos', awards: 'Premios del grupo', map: 'Nuestra ruta' },
    statLabel: { days: 'Días', photos: 'Fotos', places: 'Lugares', km: 'Kilómetros', crew: 'Grupo' },
    statsStamp: '¿FIN?',
    routeLine: 'Unos {n} km entre los lugares de las fotos',
    north: 'N',
    friendsHeading: 'Mensajes de los amigos',
    copyLine: 'Ejemplar de {name}',
    volume: 'Volumen {n}',
    photoMissing: 'Falta la foto',
    newText: 'Querido diario…',
    newStamp: 'VISITADO',
    qrCaption: 'Escanea para ver',
    packing: [
      'Pasaporte y billetes', 'Teléfono y cargador', 'Cámara', 'Zapatos cómodos', 'Chubasquero', 'Protector solar',
      'Algo de picar para el camino', 'Algo para leer',
    ],
    awards: [
      'Navegante jefe', 'Guardián de los snacks', 'Madrugador', 'Fotógrafo oficial', 'Mejor playlist del viaje',
      'Siempre perdido, siempre feliz', 'Cazador de gangas', 'Último en acostarse', 'Lector de mapas', 'Guardián del plan',
    ],
    weather: { sunny: 'Soleado', partly: 'Algo nublado', cloudy: 'Nublado', rain: 'Lluvia', snow: 'Nieve', windy: 'Viento' },
    mood: { happy: 'Feliz', loved: 'Me encantó', party: 'De fiesta', tired: 'Cansado', exhausted: 'Agotado', thoughtful: 'Pensativo' },
    sample: { train: 'Tren', wish: '¡Ojalá estuvieras aquí!', everyone: 'Toda la familia', home: 'Casa' },
    backDays: '{N} {unit}, {range}.',
    backFriends: '{N} amigos, un viaje.',
    backOne: 'El viaje de {name}.',
    closing: 'Cada página es un día que no queremos olvidar.',
    until: 'Hasta el próximo viaje',
    madeWith: 'Hecho con Travel Book',
  },
  de: {
    months: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
    shortMonths: ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'],
    weekdays: ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'],
    numbers: ['Ein', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Elf', 'Zwölf'],
    day: 'Tag {n}',
    days: 'Tage {a}–{b}',
    dayOne: 'Tag', dayMany: 'Tage',
    photoOne: 'Foto', photoMany: 'Fotos',
    placeOne: 'Ort', placeMany: 'Orte',
    sunrise: 'Sonnenaufgang', sunset: 'Sonnenuntergang',
    height: ' · bis {h} m',
    crewTitle: 'Wer dabei war',
    crewStamp: 'CREW',
    dedicationLabel: 'Dieses Exemplar gehört',
    dedicationCrew: 'Dieses Buch gehört der ganzen Crew',
    specialTitle: { stats: 'Unsere Reise in Zahlen', packing: 'Was wir eingepackt haben', moments: 'Die schönsten Momente', awards: 'Crew-Auszeichnungen', map: 'Unsere Route' },
    statLabel: { days: 'Tage', photos: 'Fotos', places: 'Orte', km: 'Kilometer', crew: 'Crew' },
    statsStamp: 'ENDE?',
    routeLine: 'Etwa {n} km zwischen den Fotoorten',
    north: 'N',
    friendsHeading: 'Grüße von Freunden',
    copyLine: 'Exemplar von {name}',
    volume: 'Band {n}',
    photoMissing: 'Foto fehlt',
    newText: 'Liebes Tagebuch…',
    newStamp: 'BESUCHT',
    qrCaption: 'Zum Ansehen scannen',
    packing: [
      'Reisepass und Tickets', 'Handy und Ladegerät', 'Kamera', 'Bequeme Schuhe', 'Regenjacke', 'Sonnencreme',
      'Snacks für unterwegs', 'Etwas zum Lesen',
    ],
    awards: [
      'Chefnavigator', 'Snack-Hüter', 'Frühaufsteher', 'Cheffotograf', 'Beste Reise-Playlist',
      'Immer verirrt, immer glücklich', 'Schnäppchenjäger', 'Nachteule', 'Kartenprofi', 'Hüter des Plans',
    ],
    weather: { sunny: 'Sonnig', partly: 'Teils bewölkt', cloudy: 'Bewölkt', rain: 'Regen', snow: 'Schnee', windy: 'Windig' },
    mood: { happy: 'Glücklich', loved: 'Begeistert', party: 'In Feierlaune', tired: 'Müde', exhausted: 'Erschöpft', thoughtful: 'Nachdenklich' },
    sample: { train: 'Zug', wish: 'Schade, dass du nicht hier bist!', everyone: 'Alle zu Hause', home: 'Zuhause' },
    backDays: '{N} {unit}, {range}.',
    backFriends: '{N} Freunde, eine Reise.',
    // German possessive: `{name}' Reise.` when the name ends in s, ß, x or z (say.ts).
    backOne: '{name}s Reise.',
    closing: 'Jede Seite ist ein Tag, den wir nicht vergessen wollen.',
    until: 'Bis zur nächsten Reise',
    madeWith: 'Erstellt mit Travel Book',
  },
}
