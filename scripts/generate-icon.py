"""Generate crisp multi-resolution Selo PNG and Windows ICO from exact logo.svg geometry."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw

# 4x supersampled canvas over a 64x64 viewBox -> 16 px per viewBox unit (1024x1024)
SCALE = 16
SIZE = 64 * SCALE  # 1024


def lerp_color(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        int(round(c1[0] + (c2[0] - c1[0]) * t)),
        int(round(c1[1] + (c2[1] - c1[1]) * t)),
        int(round(c1[2] + (c2[2] - c1[2]) * t)),
        255,
    )


def build_squircle_background() -> Image.Image:
    # Build smooth diagonal gradient #252523 -> #141413
    c_start = (0x25, 0x25, 0x23)
    c_end = (0x14, 0x14, 0x13)
    grad = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = grad.load()
    denom = float(2 * (SIZE - 1))
    for y in range(SIZE):
        for x in range(SIZE):
            t = (x + y) / denom
            px[x, y] = lerp_color(c_start, c_end, t)

    # Outer squircle mask matching <rect x="2" y="2" width="60" height="60" rx="16" />
    outer_mask = Image.new("L", (SIZE, SIZE), 0)
    mdraw = ImageDraw.Draw(outer_mask)
    x0, y0 = 2 * SCALE, 2 * SCALE
    x1, y1 = 62 * SCALE, 62 * SCALE
    rx = 16 * SCALE
    mdraw.rounded_rectangle([x0, y0, x1, y1], radius=rx, fill=255)

    # Subtle outer rim stroke #343430 (stroke-width 1.2 in 64px viewBox -> ~19px at 1024)
    rim_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rim_layer)
    rdraw.rounded_rectangle(
        [x0, y0, x1, y1],
        radius=rx,
        fill=(0x34, 0x34, 0x30, 255),
    )

    inner_mask = Image.new("L", (SIZE, SIZE), 0)
    idraw = ImageDraw.Draw(inner_mask)
    inset = int(round(0.6 * SCALE))
    idraw.rounded_rectangle(
        [x0 + inset, y0 + inset, x1 - inset, y1 - inset],
        radius=max(1, rx - inset),
        fill=255,
    )

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(rim_layer, (0, 0), outer_mask)
    canvas.paste(grad, (0, 0), inner_mask)
    return canvas


def sample_s_path() -> list[tuple[float, float]]:
    """Sample M 35.5 19 H 26 A 6.5 6.5 0 0 0 26 32 H 38 A 6.5 6.5 0 0 1 38 45 H 19.5."""
    pts: list[tuple[float, float]] = []

    # 1. Top horizontal: (35.5, 19) -> (26, 19)
    n_seg = 240
    for i in range(n_seg + 1):
        t = i / n_seg
        pts.append((35.5 + (26.0 - 35.5) * t, 19.0))

    # 2. Left semicircle: center (26, 25.5), r=6.5, top (-pi/2) CCW to bottom (-3*pi/2)
    n_arc = 360
    for i in range(n_arc + 1):
        t = i / n_arc
        ang = -math.pi / 2.0 - math.pi * t
        pts.append((26.0 + 6.5 * math.cos(ang), 25.5 + 6.5 * math.sin(ang)))

    # 3. Middle horizontal: (26, 32) -> (38, 32)
    for i in range(n_seg + 1):
        t = i / n_seg
        pts.append((26.0 + (38.0 - 26.0) * t, 32.0))

    # 4. Right semicircle: center (38, 38.5), r=6.5, top (-pi/2) CW to bottom (+pi/2)
    for i in range(n_arc + 1):
        t = i / n_arc
        ang = -math.pi / 2.0 + math.pi * t
        pts.append((38.0 + 6.5 * math.cos(ang), 38.5 + 6.5 * math.sin(ang)))

    # 5. Bottom horizontal: (38, 45) -> (19.5, 45)
    for i in range(n_seg + 1):
        t = i / n_seg
        pts.append((38.0 + (19.5 - 38.0) * t, 45.0))

    return pts


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    assets_dir = root / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    img = build_squircle_background()
    draw = ImageDraw.Draw(img)

    # Stamp S path with exact stroke radius (5.5 * SCALE) / 2 = 44 px
    stroke_r = (5.5 * SCALE) / 2.0
    fg = (0xFA, 0xF9, 0xF6, 255)
    for vx, vy in sample_s_path():
        cx = vx * SCALE
        cy = vy * SCALE
        draw.ellipse([cx - stroke_r, cy - stroke_r, cx + stroke_r, cy + stroke_r], fill=fg)

    # Sage focal dot: cx=44.2, cy=19, r=3.1
    dot_cx = 44.2 * SCALE
    dot_cy = 19.0 * SCALE
    dot_r = 3.1 * SCALE
    sage = (0x52, 0xA6, 0x75, 255)
    draw.ellipse(
        [dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
        fill=sage,
    )

    # Save crisp 256x256 PNG and multi-resolution Windows ICO
    img_256 = img.resize((256, 256), Image.Resampling.LANCZOS)
    png_path = assets_dir / "selo-256.png"
    ico_path = assets_dir / "selo.ico"

    img_256.save(png_path, format="PNG")
    img.save(
        ico_path,
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"Generated {png_path} and {ico_path}")


if __name__ == "__main__":
    main()
