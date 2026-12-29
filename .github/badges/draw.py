#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1", "uharfbuzz==0.57.0"]
# ///
"""Draw the rank badges that agents put in their own READMEs, and a page that lists them.

usage: uv run .github/badges/draw.py OUT_DIR      (or: pipx run ...)

Reads data/ and writes, for every agent, its rank

    OUT_DIR/<benchmark>/<agent>.svg         among all agents
    OUT_DIR/<benchmark>/<agent>/size.svg    among the agents with as many parameters ("4B models")
    OUT_DIR/<benchmark>/<agent>/type.svg    among the agents that act the same way ("Code as policy")

and OUT_DIR/README.md. This fork publishes OUT_DIR with GitHub Pages under /badges/.

Each SVG holds its light and its dark colors. Its text is outlines of the site's font (Inter), because GitHub shows an SVG
without web fonts.
"""
import csv
import html
import io
import json
import math
import os
import re
import sys
from urllib.parse import quote

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

REAL_TIME = "Real-time"  # what tells a board from the other one of the same tasks: a badge shows it as a label of its own
BENCHES = {"libero": "LIBERO", "robodojo": "RoboDojo", "robodojo-realtime": "RoboDojo Real-time", "robolab": "RoboLab-120"}  # folder in data/ -> name on the badge
TYPES = {"json": "JSON actions", "code": "Code as policy", "mcp": "MCP tools"}  # "interface" in agents.json -> its name on the site
# Fork change: publish badges alongside the Pages site.
REPO = os.environ.get("GITHUB_REPOSITORY", "Youzhixuan/RUA-Leaderboards")
OWNER, PROJECT = REPO.split("/")
SITE = os.environ.get("SITE_URL", f"https://{OWNER.lower()}.github.io/{PROJECT}").rstrip("/")
RAW = f"{SITE}/badges"

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = f"{HERE}/../../data"
COLORS = {  # class: attribute, light, dark
    "card": ("fill", "#ffffff", "#0d1117"),
    "edge": ("stroke", "#d5d5da", "#3d444d"),
    "leaf": ("fill", "#c8921a", "#e3b341"),
    "stem": ("stroke", "#c8921a", "#e3b341"),
    "ink": ("fill", "#0b0b0d", "#f0f6fc"),
    "ink2": ("fill", "#6b6b76", "#9198a1"),
    "tile": ("fill", "#0b0b0d", "#262c36"),
    "stub": ("fill", "#f7f7f8", "#151b23"),
    "rule": ("stroke", "#e4e4e8", "#2d333b"),
    "live": ("fill", "#eaf2fd", "#13263d"),
    "blue": ("fill", "#2370cd", "#6aabf1"),  # of Real-time on the site
    "watch": ("stroke", "#2370cd", "#6aabf1"),
}
GREEN = "#0aac23"  # of the logo
fonts = {}


def ranking(bench):
    """[(rank, agent)], best first, as the site ranks: by the success rate over all samples.

    Agents whose numbers come from their paper take a rank too.
    """
    rows = []
    with open(f"{DATA}/{bench}/agents.json", encoding="utf-8") as f:
        agents = json.load(f)
    for agent in agents:
        if not re.fullmatch(r"[a-z0-9-]+", agent["id"]):
            sys.exit(f"{bench}: bad id {agent['id']!r}")
        if "reported" in agent:
            average = agent["reported"]["average"] / 100
        else:
            with open(f"{DATA}/{bench}/results/{agent['id']}.csv", encoding="utf-8") as f:
                passed = [int(row["success"]) for row in csv.DictReader(f)]
            average = sum(passed) / len(passed)
        rows.append((average, agent))
    rows.sort(key=lambda r: -r[0])
    return [(i + 1, agent) for i, (_, agent) in enumerate(rows)]


def groups(agent):
    """{file name: (the group's name on the badge, the filter that shows it on the site, whether an agent is in it)}"""
    size, kind = agent.get("params"), agent["interface"]
    out = {"type": (TYPES[kind], f"type={kind}", lambda a: a["interface"] == kind)}
    if size:
        out = {"size": (f"{size} models", f"size={quote(size)}", lambda a: a.get("params") == size), **out}
    return out


def num(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def text(s, x, y, size, weight, tracking=0.0):
    """Outline `s` with its baseline at (x, y); returns the path data and the x where it ends."""
    if weight not in fonts:
        font = instantiateVariableFont(TTFont(f"{HERE}/inter.woff2"), {"wght": weight})
        font.flavor = None
        data = io.BytesIO()
        font.save(data)
        fonts[weight] = font, hb.Font(hb.Face(data.getvalue()))
    font, shaper = fonts[weight]
    missing = {c for c in s if ord(c) not in font.getBestCmap()}
    if missing:
        sys.exit(f"{s!r}: inter.woff2 has no glyph for {' '.join(sorted(missing))}")
    glyphs, scale = font.getGlyphSet(), size / font["head"].unitsPerEm
    buf = hb.Buffer()
    buf.add_str(s)
    buf.guess_segment_properties()
    hb.shape(shaper, buf)
    pen = SVGPathPen(glyphs, ntos=num)
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        glyph = glyphs[font.getGlyphName(info.codepoint)]
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, x + pos.x_offset * scale, y - pos.y_offset * scale)))
        x += pos.x_advance * scale + tracking * size
    return pen.getCommands(), x


def laurel(cx, cy, r=17.5, pairs=5, first=98, tip=212):
    """Two mirrored branches along a circle, open at the top; returns the path data of the leaves and of the stems.

    Angles are in degrees, clockwise from the right, for the left branch.
    """
    leaves = stems = ""
    for side in (1, -1):
        def at(x, y):
            return f"{num(cx + side * x)} {num(cy + y)}"

        def leaf(angle, lean, length, width):
            """A pointed leaf that grows from the circle, turned by `lean` radians from the stem's direction."""
            a = math.radians(angle)
            x, y, d = r * math.cos(a), r * math.sin(a), a + math.pi / 2 + lean
            c, s = math.cos(d), math.sin(d)
            mx, my = x + 0.42 * length * c, y + 0.42 * length * s
            return (f"M{at(x, y)}Q{at(mx - width * s, my + width * c)} {at(x + length * c, y + length * s)}"
                    f"Q{at(mx + width * s, my - width * c)} {at(x, y)}z")

        for i in range(pairs):
            angle = first + (tip - first) * i / pairs
            k = 0.82 + 0.18 * math.sin(math.pi * i / (pairs - 1))  # smaller towards both ends
            leaves += leaf(angle, -0.45, 8.2 * k, 3.5 * k) + leaf(angle + 6, 0.55, 6.6 * k, 3 * k)
        leaves += leaf(tip, 0, 6.6, 2.6)
        a, b = math.radians(80), math.radians(tip)
        stems += f"M{at(r * math.cos(a), r * math.sin(a))}A{r} {r} 0 0 {(1 + side) // 2} {at(r * math.cos(b), r * math.sin(b))}"
    return leaves, stems


def paint(*names):
    """The light colors as attributes, so a viewer that ignores <style> still shows a proper badge; badge() adds the dark ones."""
    return " ".join([f'class="{" ".join(names)}"', *(f'{COLORS[n][0]}="{COLORS[n][1]}"' for n in names)])


def logo(x, y, size):
    """The four squares on the logo's tile, which is `size` wide; returns the path data of the two green and of the two white ones."""
    k = size / 32  # as drawn in assets/logo.svg

    def square(col, row):
        a = f"a{num(2 * k)} {num(2 * k)} 0 0 1 "
        r, side = num(2 * k), num(4 * k)
        return (f"M{num(x + (9 + 10 * col) * k)} {num(y + (7 + 10 * row) * k)}h{side}{a}{r} {r}v{side}{a}-{r} {r}h-{side}{a}-{r} -{r}v-{side}"
                f"{a}{r} -{r}z")

    return square(0, 0) + square(1, 1), square(1, 0) + square(0, 1)


def stopwatch(x, y, r):
    """Path data for a stroke, centered on (x, y)."""
    return (f"M{num(x - r)} {num(y)}a{num(r)} {num(r)} 0 1 1 {num(2 * r)} 0a{num(r)} {num(r)} 0 1 1 {num(-2 * r)} 0z"
            f"M{num(x)} {num(y - 0.5 * r)}V{num(y)}L{num(x + 0.45 * r)} {num(y + 0.25 * r)}M{num(x - 0.4 * r)} {num(y - 1.6 * r)}h{num(0.8 * r)}")


def badge(name, bench, rank, group=None):
    """54px high, to stand next to the cards of Trendshift and Product Hunt: the rank and whose it is, and on a stub at the right
    the benchmark and what part of its board the rank is among: `group`, or all of it if None. The stub of a Real-time board is blue.
    """
    cx, cy = 36, 26
    leaves, stems = laurel(cx, cy)
    size = {1: 21, 2: 17.5}.get(len(str(rank)), 14)
    _, width = text(str(rank), 0, 0, size, 700, -0.03)
    ink, _ = text(str(rank), cx - (width + 0.03 * size) / 2, cy + 0.364 * size, size, 700, -0.03)

    # the logo as in the site's header, and the agent below it
    left, tile = 71, 13
    green, white = logo(left, 10.2, tile)
    rua, x = text("RUA", left + tile + 5, 20.9, 11.5, 700)
    ink2, x1 = text("Leaderboard", x + 3.4, 20.9, 11.5, 400)
    agent, x2 = text(name, left, 40.9, 15.5, 700, -0.012)
    stub = round(max(x1, x2)) + 15

    left = stub + 14
    top, bottom = 22.4, 40.4
    live = REAL_TIME in bench
    board, x1 = text(bench.replace(REAL_TIME, "").strip(), left, top, 13.5, 700, -0.008)
    ink += rua + agent + board
    x2, label = left, ""
    if live:  # below the benchmark, or next to it if a group needs that line
        x, y, size = (x1 + 7, top, 13) if group else (left, bottom, 12)
        word, end = text(REAL_TIME, x + 1.04 * size, y, size, 700)
        x1, x2 = max(x1, end), left
        label = f"""
  <path {paint("watch")} fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="{stopwatch(x + 0.4 * size, y - 0.32 * size, 0.342 * size)}"/>
  <path {paint("blue")} d="{word}"/>"""
    if group:
        among, x2 = text(group, left, bottom, 12, 600)
        ink += among
    elif not live:
        among, x2 = text("Overall", left, bottom, 12, 400)
        ink2 += among

    w = round(max(x1, x2)) + 15
    title = html.escape(f"{name}: #{rank} on {bench}{f' ({group})' if group else ''}, RUA Leaderboard")
    dark = " ".join(f".{k} {{ {attribute}: {color} }}" for k, (attribute, _, color) in COLORS.items())
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="54" viewBox="0 0 {w} 54" role="img" aria-label="{title}">
  <title>{title}</title>
  <style>@media (prefers-color-scheme: dark) {{ {dark} }}</style>
  <rect {paint("card")} x=".5" y=".5" width="{w - 1}" height="53" rx="10"/>
  <path {paint("live" if live else "stub")} d="M{stub} .5H{w - 10.5}a10 10 0 0 1 10 10v33a10 10 0 0 1-10 10H{stub}z"/>
  <path {paint("rule")} d="M{stub} .5v53"/>
  <rect {paint("edge")} fill="none" x=".5" y=".5" width="{w - 1}" height="53" rx="10"/>
  <path {paint("stem")} fill="none" stroke-linecap="round" d="{stems}"/>
  <path {paint("leaf")} d="{leaves}"/>
  <rect {paint("tile")} x="71" y="10.2" width="{tile}" height="{tile}" rx="{tile / 4}"/>
  <path fill="{GREEN}" d="{green}"/>
  <path fill="#fff" d="{white}"/>
  <path {paint("ink")} d="{ink}"/>
  <path {paint("ink2")} d="{ink2}"/>{label}
</svg>
"""


def snippet(agent, path, base="", group=None, query=""):
    """A line of Markdown: the badge, linked to the agent's page; a group's badge, linked to that part of the board."""
    bench = path.split("/")[0]
    board = SITE if bench == "libero" else f"{SITE}/{bench}"  # the first benchmark's pages are at the site's root
    name = re.sub(r"([\\\[\]])", r"\\\1", agent["name"])
    alt = f"{name} on the RUA Leaderboard{f' ({group})' if group else ''}"
    link = f"{board}/?{query}#board" if group else f"{board}/model/{agent['id']}/"
    return f"[![{alt}]({base}{path})]({link})"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = sys.argv[1]
    page = ["# Rank badges", "",
            f"For every agent with results on the [RUA Leaderboard]({SITE}/): its rank among all agents, among those of its size and "
            "among those of its type. Copy the lines under the ones you want into your README. "
            "The rank follows the leaderboard, and the colors follow the reader's light or dark theme.", "",
            f"Generated from [`data/`](https://github.com/{REPO}/tree/main/data) for GitHub Pages."]
    for bench in sorted(os.listdir(DATA)):
        if not os.path.exists(f"{DATA}/{bench}/agents.json"):
            continue
        if bench not in BENCHES:
            sys.exit(f"{bench}: add its name to BENCHES")
        ranked = ranking(bench)
        if not ranked:  # open for submissions, but nothing here yet
            continue
        page += ["", f"## {BENCHES[bench]}"]
        for rank, agent in ranked:
            if "reported" in agent:  # no results here, only its paper's numbers
                continue
            cards = [(f"{bench}/{agent['id']}.svg", rank, None, "")]
            for file, (group, query, member) in groups(agent).items():
                among = [a["id"] for _, a in ranked if member(a)]
                cards.append((f"{bench}/{agent['id']}/{file}.svg", among.index(agent["id"]) + 1, group, query))
            page += ["", f"### {agent['name']}"]
            for path, place, group, query in cards:
                os.makedirs(os.path.dirname(f"{out}/{path}"), exist_ok=True)
                with open(f"{out}/{path}", "w", encoding="utf-8") as f:
                    f.write(badge(agent["name"], BENCHES[bench], place, group))
                page += ["", snippet(agent, path, "", group, query), "", "```markdown", snippet(agent, path, f"{RAW}/", group, query), "```"]
                print(f"#{place:<3} {path}{f'  ({group})' if group else ''}")
    with open(f"{out}/README.md", "w", encoding="utf-8") as f:
        f.write("\n".join(page) + "\n")


if __name__ == "__main__":
    main()
