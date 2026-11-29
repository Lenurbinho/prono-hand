# Dessine le logo (émeraude + zone de but) en SVG et en PNG. Besoin : Pillow.
# Utilisation : python scripts/outils/icones.py
import math
from pathlib import Path
from PIL import Image, ImageDraw

SORTIE = Path(__file__).resolve().parents[2] / "icones"
NUIT, SOL, CRAIE = "#06130d", "#006b47", "#f1f7f2"
FACETTES = ["#1fe09a", "#12c784", "#00a86b", "#008a58", "#00553a", "#007d51", "#009c63", "#16d08c"]
EXT = [(20, 4), (44, 4), (60, 20), (60, 44), (44, 60), (20, 60), (4, 44), (4, 20)]
INT = [(32 + (x - 32) * 0.7, 32 + (y - 32) * 0.7) for x, y in EXT]
HAUT = INT[0][1]


def arc(rayon, debut, fin, n=40):
    """Points d'un arc centré sur le milieu du bord haut de la table."""
    angles = [math.radians(debut + (fin - debut) * i / n) for i in range(n + 1)]
    return [(32 + rayon * math.cos(a), HAUT + rayon * math.sin(a)) for a in angles]


TRAITS = [arc(8.2, 0, 180)] + [arc(15, d, d + 14, 8) for d in (27, 55, 83, 111, 139)]
BALLE = (32, HAUT + 25, 4.2)


def svg():
    pts = lambda p: " ".join(f"{x:.1f},{y:.1f}" for x, y in p)
    corps = [
        f'<polygon fill="{c}" points="{pts([EXT[i], EXT[(i + 1) % 8], INT[(i + 1) % 8], INT[i]])}"/>'
        for i, c in enumerate(FACETTES)
    ]
    corps.append(f'<polygon fill="{SOL}" points="{pts(INT)}"/>')
    corps += [f'<polyline fill="none" stroke="{CRAIE}" stroke-width="2.6" points="{pts(t)}"/>' for t in TRAITS]
    x, y, r = BALLE
    corps.append(f'<circle cx="{x}" cy="{y:.1f}" r="{r}" fill="{CRAIE}"/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">{"".join(corps)}</svg>\n'


def png(taille, part):
    """part : place du logo dans l'icône (le reste est la marge de sécurité)."""
    n = taille * 4
    img = Image.new("RGB", (n, n), NUIT)
    d = ImageDraw.Draw(img)
    k = n * part / 64
    o = n * (1 - part) / 2
    p = lambda pts: [(o + x * k, o + y * k) for x, y in pts]
    for i, c in enumerate(FACETTES):
        d.polygon(p([EXT[i], EXT[(i + 1) % 8], INT[(i + 1) % 8], INT[i]]), fill=c)
    d.polygon(p(INT), fill=SOL)
    for t in TRAITS:
        d.line(p(t), fill=CRAIE, width=round(2.6 * k), joint="curve")
    x, y, r = BALLE
    d.ellipse(p([(x - r, y - r), (x + r, y + r)]), fill=CRAIE)
    return img.resize((taille, taille), Image.LANCZOS)


def badge(taille):
    """Petite icône blanche sur fond transparent, pour la barre d'état Android."""
    n = taille * 4
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = n / 40
    p = lambda pts: [((x - 12) * k, (y - HAUT + 4) * k) for x, y in pts]
    for t in TRAITS:
        d.line(p(t), fill="white", width=round(3 * k), joint="curve")
    x, y, r = BALLE
    d.ellipse(p([(x - r, y - r), (x + r, y + r)]), fill="white")
    return img.resize((taille, taille), Image.LANCZOS)


badge(96).save(SORTIE / "badge-96.png", optimize=True)
(SORTIE / "logo.svg").write_text(svg(), encoding="utf-8", newline="\n")
png(192, 0.86).save(SORTIE / "icone-192.png", optimize=True)
png(512, 0.86).save(SORTIE / "icone-512.png", optimize=True)
png(512, 0.66).save(SORTIE / "icone-masque-512.png", optimize=True)
png(180, 0.80).save(SORTIE / "apple-180.png", optimize=True)
