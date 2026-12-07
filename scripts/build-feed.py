"""Render the public changelog as an Atom feed."""
from xml.etree import ElementTree as ET

PUBLIC = "https://jonaraphael.com/globalwatch/"
FEED = "https://jonaraphael.com/global-gw-watch/feed.xml"
ATOM = "http://www.w3.org/2005/Atom"


def atom(changes, names):
    ET.register_namespace("", ATOM)
    feed = ET.Element(f"{{{ATOM}}}feed")

    def add(parent, tag, text=None, **attributes):
        element = ET.SubElement(parent, f"{{{ATOM}}}{tag}", attributes)
        element.text = text
        return element

    changes = sorted(changes, key=lambda item: item["date"], reverse=True)
    add(feed, "id", PUBLIC)
    add(feed, "title", "Global * Watch")
    add(feed, "subtitle", "Confirmed changes to the registry and candidate list.")
    add(feed, "link", href=PUBLIC)
    add(feed, "link", href=FEED, rel="self")
    add(feed, "updated", (changes[0]["date"] if changes else "1970-01-01") + "T00:00:00Z")
    add(add(feed, "author"), "name", "Jona Raphael")

    for change in changes:
        slug, kind, date = (change[key] for key in ("id", "type", "date"))
        scope, name = names.get(slug, ("registry", slug))
        if slug not in names:
            fragment = scope
        elif scope == "registry":
            fragment = f"/watch/{slug}"
        else:
            fragment = f"candidate-{slug}"
        entry = add(feed, "entry")
        add(entry, "id", f"{PUBLIC}#change/{date}/{kind}/{slug}")
        add(entry, "title", f"{kind.replace('-', ' ').capitalize()} · {name}")
        add(entry, "updated", date + "T00:00:00Z")
        add(entry, "link", href=f"{PUBLIC}#{fragment}")
        add(entry, "category", term=kind)
        add(entry, "summary", change["text"])

    ET.indent(feed)
    return ET.tostring(feed, encoding="utf-8", xml_declaration=True) + b"\n"
