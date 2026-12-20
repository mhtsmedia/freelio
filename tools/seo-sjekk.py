"""Sjekker at sidene er klare for Google og andre søkemotorer. Endrer ingenting.
Kjør før hver push: python3 tools/seo-sjekk.py

Sjekker tittel, beskrivelse, canonical, ikon, strukturert data og lenker på de offentlige sidene,
og at sitemap.xml stemmer med filene. Avslutter med feilkode 1 hvis noe er galt."""
import glob, json, os, re, struct, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.stdout.reconfigure(encoding='utf-8')
SITE = 'https://freelio.no/'
# Sider med innhold fra adressen (?id=). js/app.js (H.seo) setter tittel og canonical når innholdet er hentet.
DYNAMISK = {'frilanser'}
feil = []

def finn(pat, s):
    m = re.search(pat, s, re.S | re.I)
    return m.group(1).strip() if m else None

def ikonfeil(html):
    """Google viser ikonet ved siden av søketreffet, men støtter ikke SVG. Ett kvadratisk PNG på minst 48 px."""
    ikoner = re.findall(r'<link rel="(?:shortcut )?icon" href="([^"]*)"', html)
    if len(ikoner) != 1:
        return f'har {len(ikoner)} ikoner (rel="icon"), skal ha 1'
    if not ikoner[0].endswith('.png') or not os.path.isfile(ikoner[0]):
        return f'ikonet «{ikoner[0]}» må være en PNG som finnes, Google viser ikke SVG'
    bredde, hoyde = struct.unpack('>II', open(ikoner[0], 'rb').read(24)[16:24])
    if bredde != hoyde or bredde < 48:
        return f'ikonet er {bredde}x{hoyde}, skal være kvadratisk og minst 48 px'

sider = {}
for fil in sorted(glob.glob('*.html')):
    if fil.startswith('google'):
        continue  # bekreftelsesfil for Google, ikke en side
    s = open(fil, encoding='utf-8').read()
    sider[fil[:-5]] = {
        'html': s,
        'tittel': finn(r'<title>(.*?)</title>', s),
        'besk': finn(r'<meta name="description" content="([^"]*)"', s),
        'canonical': finn(r'<link rel="canonical" href="([^"]*)"', s),
        'noindex': bool(re.search(r'<meta name="robots" content="[^"]*noindex', s)),
        'bilde': finn(r'<meta property="og:image" content="([^"]*)"', s),
    }

def adresse(navn):
    return SITE if navn == 'index' else SITE + navn

titler, beskrivelser = {}, {}
for navn, p in sider.items():
    if not p['tittel']:
        feil.append(f'{navn}: mangler tittel')
    if ikonfeil(p['html']):
        feil.append(f'{navn}: {ikonfeil(p["html"])}')
    for blokk in re.findall(r'<script type="application/ld\+json">(.*?)</script>', p['html'], re.S):
        try:
            json.loads(blokk)
        except ValueError as e:
            feil.append(f'{navn}: ugyldig strukturert data ({e})')
    # Lenker i HTML-en (ikke i skriptene) skal peke til filer som finnes
    utenskript = re.sub(r'<script.*?</script>', '', p['html'], flags=re.S)
    for href in re.findall(r'href="([^"]*)"', utenskript):
        if re.match(r'(?:https?:|mailto:|tel:|data:|#)', href):
            continue
        sti = re.split(r'[?#]', href)[0]
        if sti in ('', './'):
            continue
        if not (os.path.isfile(sti) or os.path.isfile(sti + '.html')):
            feil.append(f'{navn}: lenken «{href}» peker til noe som ikke finnes')
    if p['noindex']:
        continue
    if p['tittel'] and len(p['tittel']) > 65:
        feil.append(f'{navn}: tittelen er {len(p["tittel"])} tegn, Google kutter rundt 60')
    if not p['besk']:
        feil.append(f'{navn}: mangler beskrivelse')
    elif not 50 <= len(p['besk']) <= 160:
        feil.append(f'{navn}: beskrivelsen er {len(p["besk"])} tegn (bør være 50 til 160)')
    if navn in DYNAMISK:
        if p['canonical']:
            feil.append(f'{navn}: skal ikke ha fast canonical, den settes av H.seo')
    elif p['canonical'] != adresse(navn):
        feil.append(f'{navn}: canonical er {p["canonical"]}, skal være {adresse(navn)}')
    if not p['bilde'] or not os.path.isfile(p['bilde'].replace(SITE, '')):
        feil.append(f'{navn}: delingsbildet (og:image) finnes ikke')
    for felt, sett in (('tittel', titler), ('besk', beskrivelser)):
        if p[felt] in sett:
            feil.append(f'{navn}: samme {felt} som {sett[p[felt]]}')
        sett[p[felt]] = navn
    # Faste sider skal ha overskrift i selve HTML-en, siden ikke alle roboter kjører JavaScript
    if navn not in DYNAMISK:
        kropp = re.sub(r'<(script|template).*?</\1>', '', p['html'], flags=re.S)
        antall = len(re.findall(r'<h1[^>]*>\s*[^<\s]', kropp))
        if antall != 1:
            feil.append(f'{navn}: har {antall} overskrifter (h1) med tekst i HTML-en, skal ha 1')

kart = re.findall(r'<loc>([^<]*)</loc>', open('sitemap.xml', encoding='utf-8').read())
for url in kart:
    navn = url.replace(SITE, '') or 'index'
    if navn not in sider:
        feil.append(f'sitemap.xml: {url} finnes ikke')
    elif sider[navn]['noindex']:
        feil.append(f'sitemap.xml: {url} har noindex')
if len(kart) != len(set(kart)):
    feil.append('sitemap.xml: samme side står to ganger')

# Sidene for fagfelt i js/data.js skal finnes og stå i sitemap.xml
for side in re.findall(r"page: '([^']+)'", open('js/data.js', encoding='utf-8').read()):
    if side not in sider:
        feil.append(f'js/data.js: siden {side} finnes ikke')
    elif adresse(side) not in kart:
        feil.append(f'sitemap.xml: mangler {side}')

for f in feil:
    print('FEIL ', f)
print(f'{len(sider)} sider og {len(kart)} adresser i sitemap.xml sjekket, {len(feil)} feil')
sys.exit(1 if feil else 0)
