"""Loopback fixture for sealed static artifacts. No directory listing or upstream."""
import gzip
import mimetypes
import os
import secrets
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

def preview(root, key, port=0, redirects=None):
    root = Path(root).resolve()
    files = {'/' + p.relative_to(root).as_posix(): p for p in root.rglob('*')
             if p.is_file() and p.resolve() == p}
    redirects = {'/index.html': '/', **(redirects or {})}
    if not key or '/404.html' not in files:
        raise ValueError('Missing credentials or error document')

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def end_headers(self):
            self.send_header('X-Robots-Tag', 'noindex')
            self.send_header('Cache-Control', 'private, no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Security-Policy',
                             "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'")
            super().end_headers()

        def do_GET(self):
            if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + key):
                self.send_response(401)
                self.send_header('WWW-Authenticate', 'Bearer')
                self.end_headers()
                return
            url = urlsplit(self.path)
            path = url.path
            if path in redirects:
                target = redirects[path]
                assert target in files or target == '/'
                self.send_response(301)
                self.send_header('Location', target + ('?' + url.query if url.query else ''))
                self.end_headers()
                return
            file = files.get(path + 'index.html' if path.endswith('/') else path)
            self.send_response(200 if file and path != '/404.html' else 404)
            file = file or files['/404.html']
            self.send_header('Content-Type', mimetypes.guess_type(file)[0] or 'application/octet-stream')
            data = file.read_bytes()
            if file.suffix in ('.html', '.ttf') and 'gzip' in self.headers.get('Accept-Encoding', ''):
                self.send_header('Content-Encoding', 'gzip')
                data = gzip.compress(data, mtime=0)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            if self.command == 'GET':
                self.wfile.write(data)

        do_HEAD = do_GET

    return ThreadingHTTPServer(('127.0.0.1', port), Handler)

if __name__ == '__main__':
    preview(sys.argv[1], os.environ['PREVIEW_KEY'], int(sys.argv[2])).serve_forever()
