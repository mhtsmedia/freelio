/* Svarene til assistenten. Brukes bare på assistent.html. Lastes etter app.js. */
(function () {
  const H = window.H, HDATA = window.HDATA;

  H.ANSWERS = {
    'Hva bør jeg se etter i en fotograf?': { text: 'Se etter dette:\n\n1. Hele serier, ikke bare de beste bildene. Be om et fullt galleri fra en lignende jobb.\n2. Bilder i samme lys som ditt oppdrag. Vinterstid betyr lite dagslys.\n3. Lik stil i redigeringen gjennom hele serien.\n4. Hvor mye du får levert, og når.\n5. Hvem som eier rettighetene til bildene.\n\nI Sammenlign ser du leveringstid, svartid og pris side om side.', act: ['sammenlign', 'Åpne sammenligning'] },
    // Prisene regnes ut fra pakkene til frilanserne som ligger på Freelio nå
    get 'Hva er en vanlig pris?'() { return { text: H.priceAnswer() }; },
    'Hva bør jeg spørre om før jeg booker?': { text: 'Gode spørsmål:\n\n· Har du reserveutstyr?\n· Hva skjer hvis du blir syk?\n· Kan jeg se en hel jobb du har gjort?\n· Er reise inkludert?\n· Hvor mange runder med endringer får jeg?' },
    'Hvordan fungerer trygg betaling?': { text: 'Du betaler når du booker. Pengene holdes av betalingspartneren vår, og frilanseren får dem først når du har godkjent leveransen.\n\nDu har 5 dager på å se over. Er noe feil, melder du fra, og pengene holdes til saken er løst. Svarer du ikke, betales pengene ut. Du kan fortsatt reklamere til frilanseren etter vanlige regler.\n\nFreelio tar 5 % av beløpet fra frilanseren.', act: ['slik-fungerer-det#betaling', 'Les mer om betaling'] },
    'Skriv annonsen for meg': { text: 'Her er et forslag for et bryllup i Bærum. Du kan endre alt før du publiserer.', act: ['ny-annonse?eksempel=1', 'Åpne utfylt annonse'] }
  };
  H.priceAnswer = () => {
    const rows = HDATA.CATS.map((c) => {
      const prices = H.all().filter((f) => f.demo === false && H.inCat(f, c.id)).map((f) => +f.from).filter((n) => n > 0);
      return prices.length ? `${c.name}: fra ${H.kr(Math.min(...prices))}${prices.length > 1 ? ' til ' + H.kr(Math.max(...prices)) : ''} (${prices.length} ${prices.length === 1 ? 'frilanser' : 'frilansere'})` : '';
    }).filter(Boolean);
    const tip = 'Sett maks budsjett litt over det du helst vil betale. Da får du flere tilbud å velge mellom.';
    return rows.length ? 'Laveste pakkepris hos frilanserne på Freelio akkurat nå:\n\n' + rows.join('\n') + '\n\nPrisen avhenger av hvor lenge oppdraget varer og hva som er med. ' + tip : 'Det er for få frilansere på Freelio ennå til å si hva som er vanlig pris. Legg ut oppdraget med et maks budsjett, så ser du hva du får av tilbud.\n\n' + tip;
  };
  H.answer = (q) => {
    if (H.ANSWERS[q]) return H.ANSWERS[q];
    const t = q.toLowerCase();
    if (/pris|koste|budsjett|dyrt/.test(t)) return H.ANSWERS['Hva er en vanlig pris?'];
    if (/betal|penger|depositum|trygg|refus/.test(t)) return H.ANSWERS['Hvordan fungerer trygg betaling?'];
    if (/annonse|skriv/.test(t)) return H.ANSWERS['Skriv annonsen for meg'];
    if (/fotograf|foto|bilde/.test(t)) return H.ANSWERS['Hva bør jeg se etter i en fotograf?'];
    if (/drone|luft/.test(t)) return { text: 'For dronefoto: spør om piloten har sertifikat (A1/A3 eller A2), om de har forsikring, og om området tillater flyging. Sjekk også at været er tatt med i avtalen.', act: ['sok?kat=drone', 'Se dronepiloter'] };
    if (/bolig|eiendom|leilighet|hytte/.test(t)) return { text: 'For boligbilder: spør om leveringstid (48 timer er vanlig), antall bilder, og om dronebilder og kveldsbilder er med.', act: ['sok?kat=eiendom', 'Se eiendomsfotografer'] };
    if (/film|video|reklame|reels|tiktok/.test(t)) return { text: 'For video: spør om lengde, format (16:9 eller 9:16), hvem som velger musikk, hvor mange runder med endringer du får, og om du får råfilene.', act: ['sok?kat=reklamefilm', 'Se videografer'] };
    return { text: 'Fortell meg hva slags jobb det gjelder, når og hvor, så hjelper jeg deg å finne riktig person og skrive en tydelig annonse.' };
  };
})();
