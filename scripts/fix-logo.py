#!/usr/bin/env python3
"""Remove thin black lines from top and right edges of tasheel-logo.png"""

try:
    from PIL import Image
except ImportError:
    print("Installing Pillow...")
    import subprocess
    subprocess.check_call(["pip", "install", "Pillow"])
    from PIL import Image

import os

script_dir = os.path.dirname(os.path.abspath(__file__))
logo_path = os.path.join(script_dir, "..", "tasaheel_desktop", "public", "tasheel-logo.png")

img = Image.open(logo_path).convert("RGBA")
w, h = img.size

# Crop 2px from top and 2px from right to remove the black border lines
# (left, top, right, bottom)
cropped = img.crop((0, 2, w - 2, h))

# Save back (overwrite)
cropped.save(logo_path)
print(f"Done. Cropped 2px from top and 2px from right. New size: {cropped.size}")
