/* Sikker tilkobling: sender http://freelio.no videre til https://freelio.no.
   GitHub Pages gjør det samme når «Enforce HTTPS» er slått på. Dette er en ekstra sperre. */
(function () {
  if (location.protocol === 'http:' && /(^|\.)freelio\.no$/.test(location.hostname)) {
    location.replace('https://freelio.no' + location.pathname + location.search + location.hash);
  }
})();
/* Fine adresser: freelio.no/om i stedet for freelio.no/om.html, og freelio.no/ i stedet for freelio.no/index.html.
   GitHub Pages viser om.html når noen går til /om, så lenkene på siden har ikke .html.
   Gamle lenker og bokmerker med .html virker fortsatt. Her ryddes bare adressefeltet. */
(function () {
  var p = location.pathname;
  var n = p.replace(/(^|\/)index(\.html)?$/, '$1').replace(/\.html$/, '');
  if (n !== p) try { history.replaceState(history.state, '', n + location.search + location.hash); } catch (e) {}
})();
/* Velger design for hele nettsiden.
   STANDARD = 'ny' gir det nye designet (css/ny.css og bunnmeny på mobil).
   STANDARD = 'finn' gir et FINN-inspirert design oppå det nye (css/ny.css + css/finn.css, og en egen forside).
   Sett STANDARD = 'gammel' for å gå tilbake til det forrige designet for alle besøkende.
   Hver besøkende kan også bytte selv med ?design=ny, ?design=finn eller ?design=gammel i adressen.
   Valget huskes i nettleseren. */
(function () {
  var STANDARD = 'finn';
  var LOV = { ny: 1, finn: 1, gammel: 1 };
  var d = STANDARD;
  try {
    var q = new URLSearchParams(location.search).get('design');
    if (LOV[q]) localStorage.setItem('freelio:design', q);
    d = localStorage.getItem('freelio:design') || STANDARD;
  } catch (e) {}
  if (!LOV[d]) d = STANDARD;
  document.documentElement.dataset.design = d;
  var css = document.getElementById('ny-css');
  if (css && d === 'gammel') css.disabled = true;
  var finn = document.getElementById('finn-css');
  if (finn && d !== 'finn') finn.disabled = true;
})();
