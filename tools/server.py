"""Kjører Freelio lokalt slik GitHub Pages gjør, der /om viser om.html.
Start med: python3 tools/server.py   (eller python3 tools/server.py 8080 for en annen port)
Åpne så http://localhost:8000"""
import http.server, os, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

class Side(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path, rest = self.path, ''
        for c in '?#':
            if c in path:
                path, r = path.split(c, 1)
                rest = c + r + rest
        if path != '/' and not path.endswith('/') and '.' not in path.rsplit('/', 1)[-1] and os.path.isfile(self.translate_path(path + '.html')):
            self.path = path + '.html' + rest
        return super().send_head()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
print(f'Freelio kjører på http://localhost:{port}')
http.server.ThreadingHTTPServer(('', port), Side).serve_forever()
