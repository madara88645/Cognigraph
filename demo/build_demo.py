#!/usr/bin/env python3
"""Build the standalone Turkish tour and an isolated copy of the complete app."""

import argparse
import base64
import json
import posixpath
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
import build as app

CORE = [
    "lib/noise",
    "lib/i18n-tr-regions",
    "brain/parcellation",
    "brain/portrait",
    "brain/geometry",
    "brain/meshcodec",
    "brain/anatomy",
    "brain/studio",
    "brain/tissue",
]
THREE = {
    "three": "build/three.module.js",
    "three/addons/utils/BufferGeometryUtils.js": "examples/jsm/utils/BufferGeometryUtils.js",
    "three/addons/controls/OrbitControls.js": "examples/jsm/controls/OrbitControls.js",
}
CDN = "https://cdn.jsdelivr.net/npm/three@0.170.0/"
FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&amp;family=Newsreader:ital,opsz,wght@0,60,350;0,60,400;1,60,350&amp;display=swap">'


def inline(path, mime):
    return "data:" + mime + ";base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def local_modules(folder, names):
    """Make r170 addons load from data URLs, which have no base for relative imports."""
    three = folder / "three"
    if json.loads((three / "package.json").read_text(encoding="utf8"))["version"] != "0.170.0":
        raise ValueError("The standalone edition needs three 0.170.0.")
    modules = {}
    todo = list(names)
    while todo:
        key = todo.pop()
        if key in modules:
            continue
        rel = "build/three.module.js" if key == "three" else key.replace("three/addons/", "examples/jsm/")
        source = (three / rel).read_text(encoding="utf8")

        def resolve(m):
            path = posixpath.normpath(posixpath.join(posixpath.dirname(key), m[1]))
            if not path.startswith("three/addons/"):
                raise ValueError(f"Unexpected addon path {path}")
            todo.append(path)
            return f"from '{path}'"

        source = re.sub(r"""from\s+['"](\.[^'"]+\.js)['"]""", resolve, source)
        modules[key] = "data:text/javascript;base64," + base64.b64encode(source.encode("utf8")).decode("ascii")
    return modules


def local_resources(folder, names):
    """Optional one-file edition. Local copies and their notices supplied by the packager."""
    imports = local_modules(folder, names)
    licence = (folder / "three/LICENSE").read_text(encoding="utf8")
    style = ""
    for family in ["manrope", "newsreader"]:
        font = folder / "@fontsource-variable" / family
        style += "/" + "* " + (font / "LICENSE").read_text(encoding="utf8") + " */\n"
        css = (font / "wght.css").read_text(encoding="utf8")
        if family == "newsreader":
            css += (font / "wght-italic.css").read_text(encoding="utf8")
        for block in re.findall(r"@font-face\s*\{[^}]+\}", css):
            if "-latin-" in block:
                block = re.sub(
                    r"url\(\./([^)]+)\)",
                    lambda m, font=font: "url(" + inline(font / m[1], "font/woff2") + ")",
                    block,
                )
                style += block.replace(" Variable", "") + "\n"
    return imports, "<!-- " + licence + " -->\n<style>\n" + style + "</style>"


def pack_app(out, resources, single):
    """Use the same self-contained libraries for the complete application in preview builds."""
    page = out / "app.html"
    html = page.read_text(encoding="utf8")
    names = re.findall(r"""^import .*? from ['"](three(?:/addons/[^'"]+)?)['"]""", html, re.M)
    modules, styles = local_resources(resources, names)
    head = '<script type="importmap">' + json.dumps({"imports": modules}) + "</script>"
    html = re.sub(r'<link [^>]*href="https://fonts\.[^>]*>\s*', "", html)
    html = re.sub(r'<script type="importmap">.*?</script>', lambda _: head + "\n" + styles, html, flags=re.S)
    page.write_text(html, encoding="utf8")
    if single:
        mesh = (out / "brain-mesh.js").read_text(encoding="ascii")
        html = html.replace('<link rel="preload" href="brain-mesh.js" as="script">', "<script>\n" + mesh + "</script>")
        single.parent.mkdir(parents=True, exist_ok=True)
        single.write_text(html, encoding="utf8")


def build_tour(out, resources=None, single=None):
    files = [app.SRC / (mod + ".js") for mod in CORE]
    files += [HERE / (mod + ".js") for mod in ["regions", "viewer", "tour"]]
    imports, chunks = [], []
    for file in files:
        external, body = app.process_js(file)
        imports.extend(s for s in external if s not in imports)
        chunks.append("// " + file.name + "\n" + body)
    modules = {k: CDN + v for k, v in THREE.items()}
    fonts = FONTS
    if resources:
        modules, fonts = local_resources(resources, THREE)
    head = '<script type="importmap">' + json.dumps({"imports": modules}) + "</script>"
    html = app.inline_brand((HERE / "index.html").read_text(encoding="utf8"))
    html = html.replace("<!-- libraries -->", head + "\n" + fonts)
    html = html.replace("/* styles */", (HERE / "studio.css").read_text(encoding="utf8"))
    html = html.replace("/* tour */", "\n".join(imports) + "\n" + "\n\n".join(chunks))
    (out / "tour.html").write_text(html, encoding="utf8")
    if single:
        # A downloaded copy should have no broken links or requests, including file://.
        mesh = (out / "brain-mesh.js").read_text(encoding="ascii")
        html = html.replace('<script src="brain-mesh.js"></script>', "<script>\n" + mesh + "</script>")
        html = re.sub(r'<a [^>]*href="app.html"[^>]*>.*?</a>', "", html, flags=re.DOTALL)
        single.parent.mkdir(parents=True, exist_ok=True)
        single.write_text(html, encoding="utf8")
    print(f"wrote {out / 'tour.html'}")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=ROOT / "demo-dist")
    ap.add_argument(
        "--resources", type=Path, help="optional local Three r170 and Manrope and Newsreader copies"
    )
    ap.add_argument("--single", type=Path, help="also create a self-contained HTML using --resources")
    ap.add_argument("--single-app", type=Path, help="also create the complete single-file application")
    args = ap.parse_args()
    out = args.out.resolve()
    if out in (ROOT, ROOT / "dist", HERE, app.SRC):
        ap.error("Use a separate output folder for the preview.")
    if (args.single or args.single_app) and not args.resources:
        ap.error("--single and --single-app need --resources.")
    out.mkdir(exist_ok=True, parents=True)
    app.main(out, page="app.html")
    if args.resources:
        pack_app(out, args.resources, args.single_app)
    build_tour(out, args.resources, args.single)
    # A bare preview URL must always open all six modes. Keep previously shared
    # /app.html links working, including file:// and servers without redirects.
    (out / "index.html").write_bytes((out / "app.html").read_bytes())


if __name__ == "__main__":
    main()
