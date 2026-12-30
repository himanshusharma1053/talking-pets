#!/usr/bin/env python3
"""Build realistic hero-pet assets.

1. Cut the bunny/panda/fox/tangelo sprite sheets in assets-src/ (three identical
   poses per sheet on a flat mint background: idle | sing | blink) into
   transparent WebP cutouts in assets/pets/, normalised to a shared
   900px-tall canvas per pet so the layers crossfade without jumping.
2. Repair Biscuit (puppy): the generated sing/blink variants are white where
   the idle is cream, and the blink pose does not match. The sing layer is
   recoloured to the idle's cream (only the mouth is ever shown, clipped in
   hero-pet.js), and the blink is rebuilt from the idle itself with only the
   eyes closed, so pose and colour match exactly.
3. Regenerate the hero picker thumbnails in assets/pets/thumbs/ from the
   idle cutouts. The full layers ship as separate WebP files and load
   only for the picked pet (no base64 module). The 3D pets' thumbs in
   the same folder are renders from js/pet3d.js renderThumbnails.

Run: python3 scripts/build-hero-assets.py   (needs Pillow, numpy, scipy)
"""
import io
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SHEETS = {"bunny": "bunny-sheet.webp", "panda": "panda-sheet.webp",
          "fox": "fox-sheet.webp", "tangelo": "tangelo-sheet.webp"}
VARIANTS = ["idle", "sing", "blink"]
CANVAS_H = 900          # matches puppy/kitten cutouts
PET_H = 888             # pet height inside the canvas (6px top/bottom)
MIN_KB, MAX_KB = 45, 108


def cutout(panel: Image.Image) -> Image.Image:
    """Remove the flat background: flood-fill from the borders, feather the
    edge by colour distance, and un-blend the background colour (despill)."""
    px = np.asarray(panel.convert("RGB")).astype(np.float32)
    border = np.concatenate([px[0], px[-1], px[:, 0], px[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((px - bg) ** 2).sum(axis=2))
    labels, _ = ndimage.label(dist < 34)
    edge_labels = set(np.unique(np.concatenate(
        [labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    background = np.isin(labels, list(edge_labels))
    edge_zone = ndimage.binary_dilation(background, iterations=3) & (dist < 46)
    alpha = np.full(dist.shape, 255.0, np.float32)
    ramp = np.clip((dist - 8) / (40 - 8), 0, 1) * 255
    alpha[edge_zone] = ramp[edge_zone]
    alpha[background & (dist < 10)] = 0
    alpha = ndimage.gaussian_filter(alpha, 0.7)
    alpha[background & (dist < 8)] = 0
    a = (alpha / 255.0)[..., None]
    fg = np.where(a > 0.02, (px - (1 - a) * bg) / np.maximum(a, 0.02), px)
    # Drop residue (bg patches, slivers of the neighbouring copy): keep only
    # the largest solid component, plus a few px of feather around it.
    solid, n = ndimage.label(alpha > 60)
    if n > 1:
        largest = 1 + np.argmax(ndimage.sum(alpha > 60, solid, range(1, n + 1)))
        keep = ndimage.binary_dilation(solid == largest, iterations=6)
        alpha[~keep] = 0
    fg = np.where(alpha[..., None] < 12, 0, fg)
    rgba = np.dstack([np.clip(fg, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def save_webp(img: Image.Image, path: str) -> int:
    """Save at the highest quality that stays inside the size budget."""
    for quality in (86, 80, 74, 68, 62, 56, 50, 44):
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=quality, method=4)
        if buf.tell() <= MAX_KB * 1024 or quality == 44:
            with open(path, "wb") as fh:
                fh.write(buf.getvalue())
            return buf.tell()
    raise AssertionError("unreachable")


def build_pet(pet: str, sheet: str) -> None:
    src = Image.open(os.path.join(ROOT, "assets-src", sheet)).convert("RGB")
    panel_w = src.width // 3
    panels = [cutout(src.crop((i * panel_w, 0, (i + 1) * panel_w, src.height)))
              for i in range(3)]
    # The copies are not spaced exactly by thirds, so register the variants
    # by their solid bboxes: one shared scale, centred, feet on the baseline.
    boxes = []
    for img in panels:
        ys, xs = np.where(np.asarray(img.getchannel("A")) > 60)
        boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    heights = sorted(b[3] - b[1] for b in boxes)
    scale = PET_H / heights[1]  # median height
    canvas_w = round(max(b[2] - b[0] for b in boxes) * scale) + 28
    for variant, img, (x0, y0, x1, y1) in zip(VARIANTS, panels, boxes):
        pad = 8
        cut = img.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad))
        cut = cut.resize((round(cut.width * scale), round(cut.height * scale)),
                         Image.LANCZOS)
        canvas = Image.new("RGBA", (canvas_w, CANVAS_H), (0, 0, 0, 0))
        # Centre the solid bbox horizontally; its bottom sits at y=894.
        px = round(canvas_w / 2 - (pad + (x1 - x0) / 2) * scale)
        py = round(CANVAS_H - 6 - (pad + (y1 - y0)) * scale)
        canvas.paste(cut, (px, py), cut)
        path = os.path.join(ROOT, "assets", "pets", f"{pet}-{variant}.webp")
        size = save_webp(canvas, path)
        flag = "" if MIN_KB * 1024 <= size <= MAX_KB * 1024 else "  <-- outside budget"
        print(f"  -> assets/pets/{pet}-{variant}.webp {canvas.size} {size // 1024}KB{flag}")


# Biscuit's eye boxes in puppy-idle.webp (576x900), measured from the dark
# eye blobs. The head tilts, so the eyes sit at different heights.
PUPPY_EYES = [(175, 195, 242, 256), (350, 160, 411, 222)]


def _torso_median(img: Image.Image) -> np.ndarray:
    px = np.asarray(img.convert("RGBA")).astype(np.float32)
    region = px[450:650]
    return np.median(region[region[:, :, 3] > 200][:, :3], axis=0)


def build_puppy() -> None:
    """Recolour puppy-sing cream and rebuild puppy-blink from the idle."""
    pets = os.path.join(ROOT, "assets", "pets")
    idle = Image.open(os.path.join(pets, "puppy-idle.webp")).convert("RGBA")
    cream = _torso_median(idle)

    # Sing: warm the white fur to the idle's cream. Guarded by the blue/red
    # ratio so re-running the script never recolours twice.
    sing = Image.open(os.path.join(pets, "puppy-sing.webp")).convert("RGBA")
    median = _torso_median(sing)
    if median[2] / median[0] > 0.68:
        px = np.asarray(sing).astype(np.float32)
        px[:, :, :3] *= cream / median
        sing = Image.fromarray(np.clip(px, 0, 255).astype(np.uint8), "RGBA")
        size = save_webp(sing, os.path.join(pets, "puppy-sing.webp"))
        print(f"  -> assets/pets/puppy-sing.webp recoloured cream {size // 1024}KB")
    else:
        print("  puppy-sing already cream, left alone")

    # Blink: the idle itself, with fur patched over each eye (a flipped copy
    # of the forehead fur above it, feathered in) and a closed-lid arc drawn
    # on top. Everything else is pixel-identical to the idle.
    blink = idle.copy()
    px = np.asarray(idle).astype(np.float32)
    for x0, y0, x1, y1 in PUPPY_EYES:
        dark = (px[y0:y1, x0:x1, :3].mean(axis=2) < 75).sum()
        assert dark > 1500, f"eye box {(x0, y0, x1, y1)} holds no eye ({dark} dark px)"
        pad_x, pad_y = 10, 8
        box = (x0 - pad_x, y0 - pad_y, x1 + pad_x, y1 + pad_y)
        w, h = box[2] - box[0], box[3] - box[1]
        # Forehead fur from above the eye, flipped so its shading falls the
        # same way as the fur it replaces.
        fur = idle.crop((box[0], box[1] - h - 6, box[2], box[1] - 6)).transpose(
            Image.FLIP_TOP_BOTTOM)
        # A touch warmer/darker than forehead fur, like a closed eyelid.
        tinted = np.asarray(fur).astype(np.float32)
        tinted[:, :, :3] *= (0.97, 0.93, 0.88)
        fur = Image.fromarray(np.clip(tinted, 0, 255).astype(np.uint8), "RGBA")
        mask = Image.new("L", (w, h), 0)
        ImageDraw.Draw(mask).ellipse([2, 2, w - 3, h - 3], fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(6))
        blink.paste(fur, (box[0], box[1]), mask)
        # Closed lid: a happy arc where the eye was, dark warm brown.
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 + 4
        rx = (x1 - x0) / 2 * 0.78
        draw = ImageDraw.Draw(blink)
        points = []
        for i in range(25):
            u = i / 24 * 2 - 1  # -1..1 across the eye
            points.append((cx + u * rx, cy - (1 - u * u) * 13))
        draw.line(points, fill=(74, 48, 32, 255), width=8, joint="curve")
        for ex, ey in (points[0], points[-1]):
            draw.ellipse([ex - 4, ey - 4, ex + 4, ey + 4], fill=(74, 48, 32, 255))
    size = save_webp(blink, os.path.join(pets, "puppy-blink.webp"))
    print(f"  -> assets/pets/puppy-blink.webp rebuilt from idle {size // 1024}KB")


# Pet id (picker thumb name) -> idle cutout it is downscaled from.
THUMB_SOURCES = {"dog": "puppy-idle", "cat": "kitten-idle", "bunny": "bunny-idle",
                 "panda": "panda-idle", "fox": "fox-idle", "tangelo": "tangelo-idle"}


def build_thumbs() -> None:
    """Small picker thumbnails (<=240x300) so first load stays light."""
    pets_dir = os.path.join(ROOT, "assets", "pets")
    thumbs_dir = os.path.join(pets_dir, "thumbs")
    os.makedirs(thumbs_dir, exist_ok=True)
    for pet, source in THUMB_SOURCES.items():
        img = Image.open(os.path.join(pets_dir, f"{source}.webp")).convert("RGBA")
        img.thumbnail((240, 300), Image.LANCZOS)
        out = os.path.join(thumbs_dir, f"{pet}.webp")
        img.save(out, "WEBP", quality=82, method=6)
        print(f"  -> assets/pets/thumbs/{pet}.webp {img.size} {os.path.getsize(out) // 1024}KB")


if __name__ == "__main__":
    import sys
    wanted = sys.argv[1:] or [*SHEETS, "puppy"]
    for pet, sheet in SHEETS.items():
        if pet not in wanted:
            continue
        build_pet(pet, sheet)
    if "puppy" in wanted:
        build_puppy()
    build_thumbs()
