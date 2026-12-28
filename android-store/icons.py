# Makes the launcher icons from the web app's maskable icon (app/public/icons/maskable-512.png): the whole icon sits in
# the adaptive icon's 72 dp visible part, on its own corner colour; legacy icons for older Android.
import os, sys
from PIL import Image, ImageDraw
here = os.path.dirname(os.path.abspath(__file__))
src = Image.open(os.path.join(here, '..', 'app', 'public', 'icons', 'maskable-512.png')).convert('RGBA')
bg = src.getpixel((2, 2))
res = os.path.join(here, 'android', 'app', 'src', 'main', 'res')
for name, scale in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    d = os.path.join(res, 'mipmap-' + name)
    full, inner, legacy = round(108 * scale), round(72 * scale), round(48 * scale)
    fg = Image.new('RGBA', (full, full), (0, 0, 0, 0))
    fg.paste(src.resize((inner, inner), Image.LANCZOS), ((full - inner) // 2,) * 2)
    fg.save(os.path.join(d, 'ic_launcher_foreground.png'))
    src.resize((legacy, legacy), Image.LANCZOS).save(os.path.join(d, 'ic_launcher.png'))
    mask = Image.new('L', (legacy, legacy), 0); ImageDraw.Draw(mask).ellipse((0, 0, legacy - 1, legacy - 1), fill=255)
    rnd = src.resize((legacy, legacy), Image.LANCZOS); rnd.putalpha(mask); rnd.save(os.path.join(d, 'ic_launcher_round.png'))
with open(os.path.join(res, 'values', 'ic_launcher_background.xml'), 'w', newline='\n') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % bg[:3])
print('icons made, background #%02X%02X%02X' % bg[:3])
