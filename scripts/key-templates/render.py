# 0〜9, a〜d をいくつかのゴシック体・サンセリフ体で描き、gen.mjs が読む形で書き出す（Linux の fonts-ipafont-gothic, fonts-dejavu など）。
# 使い方: python3 scripts/key-templates/render.py /tmp/glyphs.bin
import struct, sys
from PIL import Image, ImageDraw, ImageFont
fonts = ['/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
 '/usr/share/fonts/truetype/freefont/FreeSans.ttf','/usr/share/fonts/truetype/freefont/FreeSansBold.ttf','/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
 '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf','/usr/share/fonts/opentype/inter/Inter-Regular.otf','/usr/share/fonts/opentype/inter/Inter-SemiBold.otf',
 '/usr/share/fonts/opentype/inter/Inter-Bold.otf','/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf','/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
 # 明朝・セリフ体（配点などが明朝体で印刷された表のため）
 '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
 '/usr/share/fonts/truetype/freefont/FreeSerif.ttf','/usr/share/fonts/truetype/crosextra/Caladea-Regular.ttf']
syms = '0123456789abcd'
out = open(sys.argv[1], 'wb')
n = 0
for f in fonts:
    font = ImageFont.truetype(f, 64)
    for s in syms:
        im = Image.new('L', (96, 96), 255); d = ImageDraw.Draw(im)
        d.text((16, 8), s, font=font, fill=0)
        bb = Image.eval(im, lambda v: 255 - v).getbbox()
        g = im.crop((bb[0]-2, bb[1]-2, bb[2]+2, bb[3]+2))
        out.write(struct.pack('<cII', s.encode(), *g.size)); out.write(g.tobytes()); n += 1
print(n, 'glyphs')
