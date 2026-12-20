"""Mutate an isolated synthetic artifact. Each corruption must stop acceptance."""
import contextlib
import io
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, 'tools')
from crawl import crawl

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory) / 'dist'
    shutil.copytree('dist-reading', root)
    paths = ['/' + str(p.relative_to(root))[:-10] for p in root.rglob('index.html')]
    for file, old, bad in [
        ('index.html', 'rel="canonical"', 'rel="alternate"'),
        ('index.html', '</head>', '<link rel="canonical" href="/"></head>'),
        ('index.html', 'https://levitatum.ru/', 'https://levitatum.ru.example/'),
        ('index.html', 'og:image"', 'og:wrong"'),
        ('index.html', 'property="og:image"', 'name="og:image"'),
        ('index.html', 'name="description"', 'property="description"'),
        ('index.html', '#main', '#missing'),
        ('index.html', 'sample.png', 'bad.png'),
        ('index.html', 'sample.avif', 'bad.avif'),
        ('index.html', 'lang="ru"', 'lang="en"'),
        ('index.html', '<title>', '<title></title><title>'),
        ('index.html', '</head>', '<meta name="google-site-verification" content="bad"></head>'),
        ('index.html', '</head>', '<link rel="preconnect" href="https://example.invalid"></head>'),
        ('sitemap.xml', '/</loc>', '/#x</loc>'),
        ('sitemap.xml', '/ru/about/', '/ru/world/'),
        ('robots.txt', 'Allow:', 'Disallow:'),
        ('404.html', 'noindex', 'index'),
    ]:
        path = root / file
        data = path.read_text()
        assert old in data
        path.write_text(data.replace(old, bad, 1))
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                crawl(root, paths)
        except (AssertionError, KeyError):
            pass
        else:
            raise AssertionError(old)
        path.write_text(data)
    soft = root / 'missing/unknown/index.html'
    soft.parent.mkdir(parents=True)
    shutil.copyfile(root / '404.html', soft)
    try:
        crawl(root, paths)
    except AssertionError:
        pass
    else:
        raise AssertionError('Accepted soft 404')
print('Rejected 18 corrupted releases')
