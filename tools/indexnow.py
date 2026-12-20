"""Sier fra til søkemotorer som bruker IndexNow (blant annet Bing) at sidene i sitemap.xml er nye eller endret.
Kjør når endringene er ute på freelio.no: python3 tools/indexnow.py
Sender bare de offentlige adressene i sitemap.xml. Google bruker ikke IndexNow."""
import json, os, re, sys, urllib.error, urllib.request
os.chdir(os.path.join(os.path.dirname(__file__), '..'))
VERT, KEY = 'freelio.no', '8231bc67c4cba0d0c84f6df84a3138c7'

urls = re.findall(r'<loc>(.*?)</loc>', open('sitemap.xml', encoding='utf-8').read())

def hent(url, data=None, headers=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers or {}), timeout=20) as r:
            return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')

# Send aldri adresser som ikke virker ennå
if hent(f'https://{VERT}/{KEY}.txt')[1].strip() != KEY:
    sys.exit('Nøkkelfilen er ikke ute på freelio.no ennå. Vent til siden er publisert og prøv igjen.')
nede = [u for u in urls if hent(u)[0] != 200]
if nede:
    sys.exit('Disse adressene i sitemap.xml svarer ikke: ' + ', '.join(nede))

body = json.dumps({'host': VERT, 'key': KEY, 'keyLocation': f'https://{VERT}/{KEY}.txt', 'urlList': urls}).encode()
kode, svar = hent('https://api.indexnow.org/indexnow', body, {'Content-Type': 'application/json; charset=utf-8'})
print(f'{len(urls)} adresser sendt. Svar fra IndexNow: {kode} {svar[:200]}')
sys.exit(0 if kode in (200, 202) else 1)
