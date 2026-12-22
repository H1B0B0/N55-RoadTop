"""Assemble the offline page and its identical Android WebView asset."""
import base64
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def text(file):
    return (ROOT / file).read_text(encoding="utf-8").strip()


def data_uri(file, media_type):
    payload = base64.b64encode((ROOT / file).read_bytes()).decode("ascii")
    return f"data:{media_type};base64,{payload}"


def inject(source, token, body):
    if source.count(token) != 1:
        raise ValueError(f"Expected a single {token} marker")
    return source.replace(token, body)


def font_css():
    css = ["/* " + text("fonts/OFL.txt") + " */"]
    for file in sorted((ROOT / "fonts").glob("*.woff")):
        weight = int(file.name.split("_")[1][:3])
        uri = data_uri(file, "font/woff")
        css.append(
            f"@font-face{{font-family:Inter;font-weight:{weight};font-display:swap;"
            f"src:url({uri}) format('woff')}}"
        )
    return "\n".join(css)


def assemble():
    scripts = {name: text(name + ".js") for name in ("import", "ble", "performance", "app")}
    for name in ("controls", "boost", "instruments", "cockpit", "telemetry", "demo", "state"):
        scripts["app"] = inject(scripts["app"], f"/*{name.upper()}*/", text(name + ".js"))
    page = inject(text("display.html"), "/*FONTS*/", font_css())
    page = inject(page, "/*STYLE*/", text("style.css") + "\n" + text("boost.css"))
    page = inject(page, "<!--SCENE-->", text("stage.svg"))
    page = inject(page, "<!--CAR-->", data_uri("M135i.png", "image/png"))
    for name, script in scripts.items():
        page = inject(page, f"/*{name.upper()}*/", script)
    return (page + "\n").encode("utf-8")


if __name__ == "__main__":
    html = assemble()
    for path in ("N55.html", "android/app/src/main/assets/N55.html"):
        target = ROOT / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(html)
        print(f"{path} · {len(html):,} octets")
