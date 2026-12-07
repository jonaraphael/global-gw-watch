"""Draft for tools/sync-globalwatch.py in the homepage repository."""
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import html5lib

SOURCE = "https://jonaraphael.com/global-gw-watch/index.html"
ASSET_ROOT = "/global-gw-watch/"
LIMIT = 100_000


def validate(document):
    if len(document) >= LIMIT:
        raise ValueError("Global * Watch HTML must be under 100 KB.")
    page = html5lib.parse(document.decode("utf-8"), namespaceHTMLElements=False)
    titles = list(page.iter("title"))
    if len(titles) != 1 or titles[0].text != "Global * Watch":
        raise ValueError("Expected the title Global * Watch.")
    if next(page.iter("base"), None) is not None:
        raise ValueError("The shell contains a base element.")
    for tag in ("script", "link", "img", "source"):
        for element in page.iter(tag):
            for attr in ("href", "src"):
                value = element.get(attr)
                if value is None:
                    continue
                parts = urlsplit(value)
                absolute_https = value.startswith("https://") and bool(parts.hostname)
                native_asset = value.startswith(ASSET_ROOT) and ".." not in parts.path.split("/")
                if not (absolute_https or native_asset):
                    raise ValueError(f"Unexpected {tag} {attr}: {value!r}")
    return document


def download():
    request = Request(SOURCE, headers={"Cache-Control": "no-cache"})
    with urlopen(request, timeout=45) as response:
        if response.geturl() != SOURCE or response.headers.get_content_type() != "text/html":
            raise ValueError(f"Unexpected response from {SOURCE}.")
        return validate(response.read(LIMIT))


if __name__ == "__main__":
    document = download()
    output = Path(__file__).resolve().parents[1] / "globalwatch/index.html"
    output.parent.mkdir(exist_ok=True)
    temporary = output.with_suffix(".tmp")
    temporary.write_bytes(document)
    temporary.replace(output)
