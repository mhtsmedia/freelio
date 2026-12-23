/* Tilkobling til Supabase. Publishable-nøkkelen er laget for å ligge i nettsiden.
   Tilgangsreglene i databasen (database/schema.sql) bestemmer hva hver bruker får lese og endre.
   Sett supabaseUrl til '' for å kjøre siden i demo-modus uten database. */
window.FREELIO_CONFIG = {
  supabaseUrl: 'https://hweftjtulzjripkkbdeb.supabase.co',
  supabaseKey: 'sb_publishable_E2sPGFAsmJ4sY8mY-UqgVA_krXARNal',
  // Innlogging med Google. Google viser adressen den sender folk tilbake til, så de sendes rett til googleHome
  // og ikke innom supabase.co. googleHome + '/logg-inn' må stå under «Authorized redirect URIs» i Google Cloud.
  // Klient-ID-en er offentlig, og må være den samme som i Supabase. På andre adresser går innloggingen via Supabase.
  googleClientId: '571868748985-gsg28ilj1jkk401j8qs4olhbov0vdv26.apps.googleusercontent.com',
  googleHome: 'https://freelio.no',
  // Kart-siden bruker OpenStreetMap. Lim inn en nøkkel fra Google Cloud (Maps JavaScript API) for å bruke Google Maps i stedet.
  // Begrens nøkkelen til nettadressen til nettsiden i Google Cloud. googleMapId er valgfri (Map ID fra Google Cloud).
  googleMapsKey: '',
  googleMapId: '',
  // Offentlig nøkkel for push-varsler (VAPID). Den hemmelige delen ligger bare i Supabase (Edge Functions -> Secrets).
  vapidPublicKey: 'BHBhcFT25yeBfj_MwEc9jSTtPBTMoMElCMMNi2lU1gPs7GVEN53Pp67b-rorKez3_doe10DvTnba34PH6N92bQI'
};
