"""Remove light background from AK Tech logo and save transparent PNG."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

ASSETS = Path(
    r"C:\Users\Administrator\.cursor\projects\c-Users-Administrator-Downloads-Tasahel-main\assets"
)
SRC_NAME = (
    "c__Users_Administrator_AppData_Roaming_Cursor_User_workspaceStorage_02756cb4fe2472be0d34ec344d0e5642_images_"
    "WhatsApp_Image_2026-07-02_at_6.36.26_AM-aaae6ec6-83b4-4544-ad81-d4f74bf7e283.png"
)
OUT = Path(__file__).resolve().parents[1] / "public" / "ak-tech-logo.png"
SRC_CANDIDATES = [
    Path(__file__).resolve().parents[1] / "public" / "ak-tech-source.png",
    ASSETS / SRC_NAME,
]


def remove_background(im: Image.Image) -> Image.Image:
    rgba = im.convert("RGBA")
    data = np.array(rgba, dtype=np.float32)
    r, g, b, a = data[:, :, 0], data[:, :, 1], data[:, :, 2], data[:, :, 3]

    # Distance from white / off-white background
    dist = np.sqrt((255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2)
    neutral = (np.abs(r - g) < 14) & (np.abs(g - b) < 14) & (r > 188) & (g > 188) & (b > 188)

    new_alpha = a.copy()
    # Hard cut for obvious background
    new_alpha[(dist < 28) | neutral] = 0
    # Feather soft edges
    feather = (dist >= 28) & (dist < 55)
    new_alpha[feather] = np.minimum(new_alpha[feather], ((dist[feather] - 28) / 27) * 255)
    # Keep logo colors fully opaque
    colored = dist >= 55
    new_alpha[colored] = 255

    out = np.dstack([r, g, b, new_alpha]).astype(np.uint8)
    result = Image.fromarray(out, "RGBA")
    bbox = result.getbbox()
    if bbox:
        result = result.crop(bbox)

    max_w = 640
    if result.width > max_w:
        ratio = max_w / result.width
        result = result.resize(
            (max_w, max(int(result.height * ratio), 1)),
            Image.Resampling.LANCZOS,
        )
    return result


def main() -> None:
    src = None
    for candidate in SRC_CANDIDATES:
        if candidate.exists():
            src = candidate
            break
    if src is None:
        raise FileNotFoundError(SRC_CANDIDATES)
    logo = remove_background(Image.open(src))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    logo.save(OUT, "PNG", optimize=True)
    arr = np.array(logo)
    transparent = int((arr[:, :, 3] == 0).sum())
    total = arr.shape[0] * arr.shape[1]
    print(f"saved {OUT} size={logo.size} transparent={transparent}/{total}")


if __name__ == "__main__":
    main()
