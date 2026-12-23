"""Build inert notebook views. Run once per selected notebook, without a kernel."""
import base64
import json
import re
import shutil
import subprocess
import sys
import threading
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

try:
    from pygments.lexers import get_lexer_by_name, get_lexer_for_filename
    from pygments.token import STANDARD_TYPES
except ImportError:
    get_lexer_by_name = None


def highlight(lines, language, file=None):
    if not get_lexer_by_name:
        return None
    lang = language.lower()
    if lines[0].startswith("%%"):
        lang = lines[0][2:].split(" ")[0].lower()
    if lang in ("pyspark", "python3", "ipython"):
        lang = "python"
    if lang in ("sql", "sparksql", "bigquery"):
        lang = "sql"
    try:
        options = {"stripnl": False, "ensurenl": False}
        lexer = get_lexer_for_filename(file, **options) if file else get_lexer_by_name(lang, **options)
    except ValueError:
        return None
    result = [[]]
    for _, token, value in lexer.get_tokens_unprocessed("\n".join(lines)):
        while token not in STANDARD_TYPES:
            token = token.parent
        for i, part in enumerate(value.split("\n")):
            if i:
                result.append([])
            if part:
                result[-1].append([STANDARD_TYPES[token], part])
    # A lexer must never change the code associated with a mark.
    if ["".join(value for _, value in row) for row in result] == lines:
        return result


class Frame(HTMLParser):
    """Extract the first static table. No source markup or CSS reaches the sheet."""
    def __init__(self):
        super().__init__()
        self.headers, self.rows = [], []
        self.active = self.finished = self.head = False
        self.row = self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "table" and not self.finished:
            self.active = True
        if not self.active:
            return
        if tag == "thead":
            self.head = True
        if tag == "tr":
            self.row = []
        if tag in ("th", "td") and self.row is not None:
            self.cell = []
        if tag == "br" and self.cell is not None:
            self.cell.append("\n")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if not self.active:
            return
        if tag in ("th", "td") and self.cell is not None:
            self.row.append("".join(self.cell).strip())
            self.cell = None
        if tag == "tr" and self.row:
            (self.headers if self.head else self.rows).append(self.row)
            self.row = None
        if tag == "thead":
            self.head = False
        if tag == "table":
            self.active, self.finished = False, True


def raster(mime, value):
    if mime == "image/svg+xml":
        if not shutil.which("rsvg-convert"):
            return None
        try:
            png = subprocess.run(
                ["rsvg-convert", "--width", "1400", "--height", "1400", "--keep-aspect-ratio"],
                input=value.encode(), capture_output=True, timeout=30, check=True,
            ).stdout
        except subprocess.SubprocessError:
            return None
        return {"type": "image/png", "image": base64.b64encode(png).decode()}
    if mime in ("image/png", "image/jpeg", "image/webp", "image/gif"):
        return {"type": mime, "image": "".join(value.split())}


def figure(src, attachments, root):
    if src.startswith("attachment:"):
        for mime, value in attachments.get(unquote(src[11:]), {}).items():
            img = raster(mime, "".join(value))
            if img:
                return img
    elif src.startswith("data:image/"):
        fmt, _, value = src.partition(",")
        if fmt.endswith(";base64") and "svg" not in fmt:
            return raster(fmt[5:-7], value)
    else:
        # No network or arbitrary filesystem reads, including via symlinks.
        try:
            url = urlsplit(src)
            path = Path(unquote(url.path))
            if url.scheme or url.netloc or path.is_absolute():
                return
            path = (root / path).resolve()
            if not path.is_relative_to(root) or not path.is_file():
                return
            mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                    ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml"}.get(path.suffix.lower())
            if mime:
                data = path.read_text() if mime.endswith("+xml") else base64.b64encode(path.read_bytes()).decode()
                return raster(mime, data)
        except (OSError, ValueError, RuntimeError):
            return


# Pandoc converts TeX to MathML. Rebuild only structural elements with inert attributes.
TAGS = set(("p h1 h2 h3 h4 h5 h6 em strong del sup sub span blockquote pre code ul ol li br "
            "table thead tbody tr td th hr div math semantics mrow mi mn mo mtext mspace "
            "mfrac msqrt mroot msub msup msubsup munder mover munderover mstyle mtable "
            "mtr mtd menclose mpadded mphantom mmultiscripts mprescripts none").split())
ATTR = set("display mathvariant stretchy accent accentunder largeop movablelimits form fence separator".split())


class Markdown(HTMLParser):
    def __init__(self, root, attachments):
        super().__init__()
        self.root, self.attachments = root, attachments
        self.tree, self.stack, self.images = [], [], []
        self.skip = False

    def append(self, item):
        (self.stack[-1]["children"] if self.stack else self.tree).append(item)

    def handle_starttag(self, tag, attrs):
        if tag == "annotation":
            self.skip = True
        if self.skip:
            return
        attrs = dict(attrs)
        positions = re.findall(r"(\d+):\d+-(\d+):(\d+)", attrs.get("data-pos", ""))
        span = {}
        if positions:
            first = min(int(a) for a, _, _ in positions)
            last = max(int(b) - (c == "1") for _, b, c in positions)
            span = {"first": first, "last": max(first, last)}
        if tag == "img":
            img = figure(attrs.get("src", ""), self.attachments, self.root)
            alt = attrs.get("alt") or "Image"
            if img:
                self.images.append({**img, **span, "alt": alt})
                self.append({"figure": len(self.images)})
            else:
                self.append("[" + alt + " · image unavailable]")
        if tag not in TAGS:
            return
        node = {"tag": tag, "children": [], **span}
        safe = {k: v for k, v in attrs.items() if k in ATTR}
        if safe:
            node["attrs"] = safe
        self.append(node)
        if tag not in ("br", "hr"):
            self.stack.append(node)

    def handle_endtag(self, tag):
        if tag == "annotation":
            self.skip = False
        elif self.stack and self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_data(self, data):
        if not self.skip and (self.stack or data.strip()):
            self.append(data)


# Starting Pandoc takes far longer than converting a cell, so one process converts them all.
# Each cell is still read on its own, without access to files.
PANDOC = """
local options = pandoc.WriterOptions { html_math_method = 'mathml', wrap_text = 'none' }
local done = {}
for i, source in ipairs(pandoc.json.decode(io.read('a'), false)) do
  local ok, html = pcall(function()
    local cell = pandoc.read(source, 'commonmark_x+sourcepos-raw_html-raw_attribute-smart', nil, {})
    return pandoc.write(cell, 'html5', options)
  end)
  done[i] = ok and html .. '\\n'
end
print(pandoc.json.encode(done))
"""


def convert(cells):
    sources = []
    for cell in cells:
        source = "\n".join(cell["lines"])
        source = re.sub(r"""<img\b[^>]*?\bsrc\s*=\s*(['"])(.*?)\1[^>]*>""",
                        lambda m: "![](<" + m[2] + ">)", source, flags=re.I)
        source = re.sub(r"\\\[|\\\]", "$$", source)
        source = re.sub(r"\\\(|\\\)", "$", source)
        # Pandoc's own command prepares a file like this. The line numbers depend on it.
        sources.append(source.expandtabs(4) + ("\n" if source.endswith("\n") else "\n\n"))
    if not sources or not shutil.which("pandoc"):
        return [None] * len(sources)
    try:
        return json.loads(subprocess.run(["pandoc", "lua", "-e", PANDOC], input=json.dumps(sources),
                                         text=True, capture_output=True, timeout=60, check=True).stdout)
    except (subprocess.SubprocessError, ValueError):
        return [None] * len(sources)


def markdown(html, attachments, root):
    if not isinstance(html, str):
        return {}
    parser = Markdown(root, attachments)
    parser.feed(html)
    return {"blocks": parser.tree, "images": parser.images}


def code(cell, language, file):
    outputs = []
    for data in cell["bundles"]:
        replacement = None
        if "text/html" in data:
            table = Frame()
            table.feed("".join(data["text/html"]))
            if table.finished and (table.headers or table.rows):
                replacement = {"type": "table", "headers": table.headers, "rows": table.rows}
        if not replacement and "image/svg+xml" in data:
            replacement = raster("image/svg+xml", "".join(data["image/svg+xml"]))
        outputs.append(replacement)
    return {"tokens": highlight(cell["lines"], language, file), "views": outputs}


if __name__ == "__main__":
    spec = json.load(sys.stdin)
    root, cells = Path(spec["root"]), spec["cells"]
    pages = []
    pandoc = threading.Thread(target=lambda: pages.extend(convert([c for c in cells if c["type"] == "markdown"])))
    pandoc.start()
    views = [code(c, spec["language"], spec.get("file")) if c["type"] == "code" else {} for c in cells]
    pandoc.join()
    for i, c in enumerate(cells):
        if c["type"] == "markdown":
            views[i] = markdown(pages.pop(0), c["attachments"], root)
    json.dump(views, sys.stdout)
