"""Cuts the display lettering down to what the game uses (src/fonts/*.woff2).

    python scripts/build-fonts.py <folder with the originals>

The originals are too big to keep here; both are under the SIL Open Font
License (the licence files sit beside the results):
  archivo-italic.woff2   Archivo, variable (weight and width), latin: the
  archivo-roman.woff2    italic and the upright.
                         https://fonts.google.com/specimen/Archivo
  NotoSansSC-Black.otf   Noto Sans SC (Source Han Sans) Black.
                         https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC

Run it again after changing any Chinese wording: tests/lib/fonts.test.ts
fails when a character is missing. Needs fontTools and brotli.
"""
import os
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src", "fonts")
# Where the game's Chinese is written (the same list as in the test).
WORDS = ["src/lib/i18n/zh.tsx", "src/lib/i18n/academy.ts", "src/lib/i18n/messages.ts", "src/lib/banter.ts"]


def chinese():
    found = set()
    for name in WORDS:
        with open(os.path.join(ROOT, name), encoding="utf8") as file:
            found |= set(re.findall(r"[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]", file.read()))
    return found


def main(originals):
    # English and figures: always black and semi-condensed (87.5%), cut at that
    # width here. Left adjustable, Safari ignores the width when it measures
    # (canvas), and names were fitted 12% too small on an iPhone.
    for original, name in (("archivo-italic", "archivo-black-italic"), ("archivo-roman", "archivo-black")):
        archivo = TTFont(os.path.join(originals, original + ".woff2"))
        archivo = instancer.instantiateVariableFont(archivo, {"wght": 900, "wdth": 87.5})
        archivo.flavor = "woff2"
        archivo.save(os.path.join(OUT, name + ".woff2"))

    # Chinese: the characters in the game's own words. Names people type fall
    # back to the device's font.
    options = subset.Options()
    options.flavor = "woff2"
    options.hinting = False
    options.layout_features = []
    options.name_IDs = [0, 1, 2, 13, 14]
    font = subset.load_font(os.path.join(originals, "NotoSansSC-Black.otf"), options)
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=[ord(c) for c in chinese()])
    cutter.subset(font)
    subset.save_font(font, os.path.join(OUT, "noto-sans-sc-black.woff2"), options)

    for name in ("archivo-black-italic.woff2", "archivo-black.woff2", "noto-sans-sc-black.woff2"):
        print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
