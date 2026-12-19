"""Verify a detached checkout of the original Levitatum site."""

import argparse
import csv
import hashlib
import io
import re
import subprocess
import sys
import tarfile
from pathlib import Path

COMMIT = "e17829a4cea18a2e424367a4d539f6d09b2fcc39"
HTML_SHA256 = "3f502db98fde31db021c26ff260a851da8e31098e1333e5d582ab6c5c6ce5cea"
HERE = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise ValueError(message)


def registries(root):
    html = (root / "index.html").read_bytes()
    require(hashlib.sha256(html).hexdigest() == HTML_SHA256, "index.html SHA-256")
    # Patterns target only this byte-identical historical markup.
    page = html.decode("utf-8")
    articles = re.findall(r'<article id="([^"]+)">(.*?)</article>', page, re.S)
    ids = [anchor for anchor, _ in articles]
    require(len(ids) == len(set(ids)) == 58, "article ids")
    nav = page.split("<nav ", 1)[-1].split("</nav>", 1)[0]
    require(ids == re.findall(r'<a href="#([^"]+)"', nav), "menu order")
    pug = (root / "templates/index.pug").read_text(encoding="utf-8")
    require(ids == re.findall(r"include blocks/stories/(\S+)", pug), "Pug order")

    anchors = [["order", "id", "fragment", "source"]]
    media = [["order", "anchor", "type", "path", "bytes", "sha256"]]
    images = videos = total = 0
    for number, (anchor, body) in enumerate(articles, 1):
        source = f"templates/blocks/stories/{anchor}.pug"
        require((root / source).is_file(), f"missing source {number}")
        anchors.append([number, anchor, "#" + anchor, source])
        for tag, path in re.findall(r'<(img|source)\b[^>]* src="([^"]+)"', body):
            require(path.startswith("assets/img/"), "unexpected media path")
            image = tag == "img"
            images += image
            videos += not image
            data = (root / path).read_bytes()
            total += len(data)
            media.append([len(media), anchor, "image" if image else "video",
                          path, len(data), hashlib.sha256(data).hexdigest()])
    require((images, videos, total) == (127, 2, 5902240), "media counts or size")
    return {"anchors.csv": anchors, "media.csv": media}


def verify_tree(git, root):
    # Git's index can skip files marked assume-unchanged. Compare actual bytes.
    archive = subprocess.check_output(git + ["archive", "--format=tar", COMMIT])
    with tarfile.open(fileobj=io.BytesIO(archive)) as snapshot:
        for member in snapshot:
            if member.isfile():
                path = root / member.name
                require(not path.is_symlink() and
                        path.read_bytes() == snapshot.extractfile(member).read(),
                        "file differs from commit")
    require(subprocess.call(git + ["diff", "--quiet", "HEAD", "--"]) == 0,
            "modified checkout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--write", action="store_true", help="regenerate both CSV files")
    args = parser.parse_args()
    root = args.checkout.resolve()
    git = ["git", "--no-replace-objects", "-C", str(root)]
    require((root / ".git").exists(), "expected checkout root")
    require(subprocess.check_output(git + ["rev-parse", "HEAD"]).decode().strip()
            == COMMIT, "wrong HEAD")
    tables = registries(root)
    outputs = {}
    for name, rows in tables.items():
        output = io.StringIO()
        csv.writer(output, lineterminator="\n").writerows(rows)
        outputs[name] = output.getvalue().encode("utf-8")
    if not args.write:
        for name, expected in outputs.items():
            require((HERE / name).read_bytes() == expected, f"{name} mismatch")
    verify_tree(git, root)
    if args.write:
        for name, expected in outputs.items():
            (HERE / name).write_bytes(expected)
    print("OK", COMMIT)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError):
        sys.exit("FAIL: file or Git operation failed")
    except ValueError as error:
        sys.exit(f"FAIL: {error}")
