"""Independent R1 checks. Only connects to the in-process loopback fixture."""
import csv
import hashlib
import http.client
import json
import re
import secrets
import struct
import threading
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from preview import preview

ORIGIN = 'https://levitatum.ru'
NS = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
ERROR = '/missing/unknown/'
SAMPLE = 'https://example.invalid/dialog'


class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.nodes = []
        self.values = {'title': '', 'h1': ''}
        self.current = None
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        assert len(attrs) == len(dict(attrs))
        assert tag not in ('script', 'noscript', 'iframe', 'object', 'base', 'embed', 'form')
        assert not any(k.startswith('on') or k in ('ping', 'hreflang', 'http-equiv') for k, _ in attrs)
        if tag in self.values:
            self.current = tag
        self.nodes.append((tag, dict(attrs)))

    def handle_endtag(self, tag):
        if self.current == tag:
            self.current = None

    def handle_data(self, data):
        if self.current:
            self.values[self.current] += data

    def all(self, tag):
        return [a for t, a in self.nodes if t == tag]

    def check(self, path, verification, contact, resources):
        for tag in ('html', 'main', 'title', 'h1'):
            assert len(self.all(tag)) == 1
        assert self.all('html')[0]['lang'] == 'ru'
        assert all(s.strip() for s in self.values.values())
        ids = [a['id'] for _, a in self.nodes if 'id' in a]
        assert len(ids) == len(set(ids))
        links = []
        canonical = []
        for tag, a in self.nodes:
            if tag == 'link':
                if a['rel'] == 'canonical':
                    canonical.append(a['href'])
                else:
                    assert a['rel'] == 'preload' and a['href'] == '/Neucha-Regular.ttf'
                    resources.add(a['href'])
            if tag == 'a':
                h = a['href']
                if h == contact:
                    assert a['rel'] == 'noreferrer noopener' and 'data-contact' in a
                else:
                    dest, sep, anchor = h.partition('#')
                    assert h and (not sep or anchor)
                    links.append((dest or path, anchor))
            for attr in ('src', 'poster'):
                if attr in a:
                    resources.add(a[attr])
            if 'srcset' in a:
                for item in a['srcset'].split(','):
                    src, width = item.split()
                    assert re.fullmatch(r'[1-9]\d*w', width)
                    resources.add(src)
        meta = {}
        for a in self.all('meta'):
            if 'charset' in a:
                assert a == {'charset': 'utf-8'}
                continue
            key = a.get('property') or a.get('name')
            assert key and key not in meta and a['content'].strip()
            assert set(a) == {'property' if key.startswith('og:') else 'name', 'content'}
            meta[key] = a['content']
        assert meta.pop('referrer') == 'no-referrer' and meta.pop('viewport')
        if path == ERROR:
            assert not canonical and meta == {'robots': 'noindex'} and ('/', 'all') in links
            return ids, links, None
        if path == '/':
            assert meta.pop('yandex-verification') == verification
        assert canonical == [ORIGIN + path]
        assert set(meta) == {'description', 'og:title', 'og:description', 'og:type', 'og:url',
                             'og:image', 'og:image:type', 'og:image:width', 'og:image:height'}
        assert meta['og:title'] == self.values['title'] and meta['og:description'] == meta['description']
        assert meta['og:url'] == canonical[0]
        assert meta['og:type'] == ('article' if path.startswith('/ru/stories/') and path != '/ru/stories/archive/' else 'website')
        assert meta['og:image'].startswith(ORIGIN + '/')
        resources.add(meta['og:image'][len(ORIGIN):])
        return ids, links, meta


def validate_map(xml, robots, paths):
    assert robots == f'User-agent: *\nAllow: /\nSitemap: {ORIGIN}/sitemap.xml\n'
    root = ET.fromstring(xml)
    assert root.tag == NS+'urlset' and not root.attrib
    for url in root:
        assert url.tag == NS+'url' and len(url) == 1 and url[0].tag == NS+'loc' and not len(url[0])
    assert sorted(u[0].text for u in root) == sorted(ORIGIN+p for p in paths)


def dimensions(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png', *struct.unpack_from('>II', data, 16)
    assert data[:2] == b'\xff\xd8'
    i = 2
    while data[i] == 255:
        if data[i+1] in (192, 193, 194):
            h, w = struct.unpack_from('>HH', data, i+5)
            return 'image/jpeg', w, h
        i += 2 + int.from_bytes(data[i+2:i+4], 'big')
    raise ValueError('Bad OG image')


def crawl(dist, paths, contact=SAMPLE, verification='example', approved=None, redirects=None):
    assert len(paths) == len(set(paths)) == 20
    key = secrets.token_hex(24)
    with preview(dist, key, redirects=redirects) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()

        def get(path, expected=200, location=None):
            assert path.startswith('/') and not path.startswith('//')
            for headers, status in [({}, 401), ({'Authorization': 'Bearer ' + key}, expected)]:
                con = http.client.HTTPConnection(*server.server_address, timeout=10)
                con.request('GET', path, headers=headers)
                res = con.getresponse()
                assert res.status == status and res.getheader('X-Robots-Tag') == 'noindex'
                assert res.getheader('Location') == (location if headers else None)
                data = res.read()
                con.close()
                if not headers:
                    assert not data
            return data

        try:
            validate_map(get('/sitemap.xml').decode(), get('/robots.txt').decode(), paths)
            get('/index.html?test=1', 301, '/?test=1')
            missing = get(ERROR, 404)
            assert missing == get('/404.html', 404) == get('/ru/', 404) == get('/en/', 404)
            ids, links, resources, titles, descriptions = {}, [], set(), set(), set()
            for path in [*paths, ERROR]:
                html = (missing if path == ERROR else get(path)).decode()
                resources.update(re.findall(r'url\(([^)]+)\)', html))
                doc = Document(html)
                ids[path], refs, meta = doc.check(path, verification, contact, resources)
                links.extend(refs)
                if meta:
                    titles.add(doc.values['title'])
                    descriptions.add(meta['description'])
                    src = meta['og:image'][len(ORIGIN):]
                    assert dimensions(get(src)) == (meta['og:image:type'], int(meta['og:image:width']), int(meta['og:image:height']))
                    if approved:
                        row = approved[path]
                        assert row[0:2] == [meta['og:title'], meta['description']]
                        assert src.startswith('/media/' + row[2].lower() + '-')
                        assert doc.values['h1'] == row[3]
                    else:
                        assert src == '/sample.png'
            assert len(titles) == len(descriptions) == 20
            for dest, anchor in links:
                assert dest in ids and (not anchor or anchor in ids[dest])
            for src in resources:
                assert re.fullmatch(r'/[a-zA-Z0-9./-]+', src) and '..' not in src
                data = get(src)
                assert data and data == (dist / src[1:]).read_bytes()
            for old, target in (redirects or {}).items():
                get(old, 301, target)
                assert hashlib.sha256(get(target)).hexdigest() in target
            print('HTTP OK', len(paths), 'pages, 404,', len(links), 'links,', len(resources), 'resources,', len(redirects or {}), 'old media')
        finally:
            server.shutdown()


def rows(file):
    with open(file, encoding='utf-8-sig') as f:
        return list(csv.reader(f))


if __name__ == '__main__':
    import sys
    if not __debug__:
        raise RuntimeError('Assertions required')
    if len(sys.argv) == 2:
        base = rows('../routes-before.csv')[1:]
        approved = {r[0]: [*r[4:7], r[2]] for r in rows('../approved.csv')[1:]}
        old = rows('../reports/old-media.csv')
        assert len(old) == 129 and [r[0] for r in old] == ['/'+r[3] for r in rows('../docs/baseline/media.csv')[1:]]
        token = re.search('name="yandex-verification" content="([^"]+)"', Path('../published.html').read_text())[1]
        crawl(Path(sys.argv[1]), [r[0] for r in base], Path('../verified-destination.txt').read_text().strip(),
              token, approved, {r[0]: r[1] for r in old})
    else:
        paths = ['/', '/ru/stories/archive/'] + ['/ru/'+p+'/' for p in ('about','world','works','workshop','contact')]
        paths += [f'/ru/works/w-{n:03}/' for n in range(1,6)]
        paths += ['/ru/stories/'+r[1]+'/' for r in rows('../docs/baseline/anchors.csv')[1:] if int(r[0]) in (1,12,28,33,50,56,57,58)]
        crawl(Path('dist-reading'), paths)
