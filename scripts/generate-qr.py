#!/usr/bin/env python3
"""Vygeneruje trvalý QR kód pro formulář výpůjčky.

Jednorázově:
    python -m pip install qrcode pillow
    python scripts/generate-qr.py
"""

from pathlib import Path

import qrcode
from qrcode.constants import ERROR_CORRECT_H
from qrcode.image.pil import PilImage
from qrcode.image.svg import SvgPathImage

FORM_URL = (
    "https://docs.google.com/forms/d/e/"
    "1FAIpQLSfl5Q3hCILUA0NhyfwZBBVmqLq9qSLVKVICjvMMYqAmvfYvvA/viewform"
)
ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "dist" / "pujcovani"


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_H, box_size=16, border=4)
    qr.add_data(FORM_URL)
    qr.make(fit=True)

    svg = qr.make_image(
        image_factory=SvgPathImage,
        fill_color="#302422",
        back_color="white",
    )
    svg.save(OUTPUT / "qr-zapujcka.svg")

    png: PilImage = qr.make_image(fill_color="#302422", back_color="white")
    png.save(OUTPUT / "qr-zapujcka.png", optimize=True)
    print(f"QR kód vygenerován: {FORM_URL}")


if __name__ == "__main__":
    main()
