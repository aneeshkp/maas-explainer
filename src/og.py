"""Draw the 1200x630 link preview. Run: python3 src/og.py"""
import pathlib
from PIL import Image, ImageDraw, ImageFont
W, H = 1200, 630
BG=(6,34,46);CARD=(11,50,66);LINE=(29,74,92);ICE=(223,241,247);SOFT=(159,195,208);PINK=(255,46,126);TEAL=(127,182,200);AMB=(245,166,35)
im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
F = '/usr/share/fonts/opentype/inter/'
fb = lambda s: ImageFont.truetype(F + 'InterDisplay-Bold.otf', s)
fm = lambda s: ImageFont.truetype(F + 'Inter-SemiBold.otf', s)
fr = lambda s: ImageFont.truetype(F + 'Inter-Regular.otf', s)
d.text((64, 54), 'Models-as-a-Service, explained', font=fb(62), fill=ICE)
d.text((66, 140), 'API keys, token limits, RHCL, Praxis, TLS, PostgreSQL and', font=fr(27), fill=SOFT)
d.text((66, 176), 'tenants in front of llm-d, and where the Batch Gateway fits.', font=fr(27), fill=SOFT)
d.rounded_rectangle((150, 270, 1050, 470), radius=22, outline=SOFT, width=2)
d.text((172, 284), 'Gateway (Envoy)', font=fr(20), fill=SOFT)
slots = [('Praxis', 'pre-auth', TEAL), ('Authorino', 'Limitador', PINK), ('Praxis', 'post-auth', TEAL), ('llm-d', 'router', AMB)]
x = 180
for a, b, c in slots:
    d.rounded_rectangle((x, 330, x + 190, 440), radius=16, fill=c)
    col = (255, 255, 255) if c == PINK else BG
    d.text((x + 20, 350), a, font=fm(28), fill=col)
    d.text((x + 20, 392), b, font=fr(22), fill=col)
    x += 212
d.rounded_rectangle((40, 350, 130, 420), radius=14, fill=CARD, outline=LINE, width=2)
d.text((52, 372), 'sk-oai', font=fm(20), fill=ICE)
d.rounded_rectangle((1070, 350, 1170, 420), radius=14, fill=CARD, outline=LINE, width=2)
d.text((1082, 372), 'vLLM', font=fm(22), fill=ICE)
d.line((130, 385, 150, 385), fill=PINK, width=4); d.line((1050, 385, 1070, 385), fill=PINK, width=4)
d.rounded_rectangle((372, 510, 602, 590), radius=14, fill=CARD, outline=LINE, width=2)
d.text((394, 528), 'maas-api', font=fm(26), fill=ICE)
d.rounded_rectangle((682, 510, 912, 590), radius=14, fill=CARD, outline=LINE, width=2)
d.text((704, 528), 'PostgreSQL', font=fm(26), fill=ICE)
d.line((487, 470, 487, 510), fill=SOFT, width=3); d.line((602, 550, 682, 550), fill=SOFT, width=3)
im.save(pathlib.Path(__file__).parent.parent / 'og-image.png', optimize=True); print(im.size)
