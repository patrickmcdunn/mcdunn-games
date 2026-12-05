#!/usr/bin/env python3
"""Bundle src/ into single-file builds. No dependencies.

  dist/pong-frenzy.html                     standalone page: open it directly or put it on any web host
  dist/artifact.html                        the same game as a page fragment for hosts that add <html>/<head>
  src/index.html                            development page that loads the separate source files
  ../../public/games/pong-frenzy/           published site page
    index.html                              (same as dist/pong-frenzy.html)
"""
import base64
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
PUBLIC = ROOT.parent.parent / "public" / "games" / "pong-frenzy"
MUSIC = SRC / "assets" / "Music" / "fsm-team-ride-that-train-16k.wav"
LOGO = SRC / "assets" / "Logo" / "Pong Frenzy Logo-White.svg"

# Load order matters: each file adds to the shared CP namespace.
SCRIPTS = [
    "config", "util", "settings", "modifiers", "entities", "obstacles", "physics", "game",
    "effects", "audio", "juice", "renderer", "input", "fullscreen", "ui", "main",
]
STYLES = ["fonts.css", "styles.css"]
TITLE = "Pong Frenzy"
VIEWPORT = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
# Keeps the full-screen app clear of notches and home indicators.
SAFE_AREA = (":root{padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) "
             "env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}")


def head(extra):
    return (
        "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
        f"<meta name=\"viewport\" content=\"{VIEWPORT}\">\n"
        "<meta name=\"theme-color\" content=\"#070414\">\n"
        "<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n"
        "<meta name=\"mobile-web-app-capable\" content=\"yes\">\n"
        "<meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\">\n"
        f"<title>{TITLE}</title>\n{extra}</head>\n<body>\n"
    )


def main():
    DIST.mkdir(exist_ok=True)
    body = (SRC / "body.html").read_text()
    logo_data = "data:image/svg+xml;base64," + base64.b64encode(LOGO.read_bytes()).decode("ascii")
    dist_body = body.replace("assets/Logo/Pong%20Frenzy%20Logo-White.svg", logo_data)
    css = "\n".join((SRC / name).read_text() for name in STYLES)
    js = "\n".join((SRC / "js" / f"{name}.js").read_text() for name in SCRIPTS)
    assert "</script" not in js.lower()

    music_data = "data:audio/wav;base64," + base64.b64encode(MUSIC.read_bytes()).decode("ascii")
    music_script = f'window.CP=window.CP||{{}};CP.MUSIC_DATA="{music_data}";\n'
    dev_music_script = 'window.CP=window.CP||{};CP.MUSIC_SRC="assets/Music/fsm-team-ride-that-train-16k.wav";\n'

    inline = f"<style>\n{css}</style>\n"
    script = f"<script>\n{music_script}{js}</script>\n"

    dist_html = head(f"<style>{SAFE_AREA}</style>\n{inline}") + dist_body + script + "</body>\n</html>\n"
    (DIST / "pong-frenzy.html").write_text(dist_html)
    (ROOT / "pong-frenzy.html").write_text(dist_html)
    (DIST / "artifact.html").write_text(
        f"<title>{TITLE}</title>\n{inline}{dist_body}<script>\n{music_script}{js}</script>")
    PUBLIC.mkdir(parents=True, exist_ok=True)
    (PUBLIC / "index.html").write_text(dist_html)

    links = "".join(f"<link rel=\"stylesheet\" href=\"{name}\">\n" for name in STYLES)
    tags = f"<script>{dev_music_script}</script>\n" + "".join(
        f"<script src=\"js/{name}.js\"></script>\n" for name in SCRIPTS)
    (SRC / "index.html").write_text(
        head(f"<style>{SAFE_AREA}</style>\n{links}") + body + tags + "</body>\n</html>\n")

    for path in sorted(DIST.glob("*.html")):
        print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
