"""Draws the PUNCH coin. Run: python tools/make-coin.py  (from the project folder)
Photo: Daiei Onoguchi, CC BY-SA 4.0 (Wikimedia Commons) -> the coin image is CC BY-SA 4.0 too."""
import math
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

S = 1024; C = S / 2
SRC, CX, CY, CR = "web/public/punch/punch-2.jpg", 640, 640, 430   # photo crop: centre + radius (tuning knob)
GOLD_HI, GOLD_LO, BAND = (247, 184, 112), (122, 58, 22), (18, 12, 10)
SERIF = "C:/Windows/Fonts/georgiab.ttf"; JP = "C:/Windows/Fonts/YuGothB.ttc"

def disc(r):
    m = Image.new("L", (S, S), 0); ImageDraw.Draw(m).ellipse((C - r, C - r, C + r, C + r), fill=255); return m

def radial(r_in, r_out, a, b):
    img = Image.new("RGB", (S, S)); px = img.load()
    for y in range(S):
        for x in range(S):
            d = math.hypot(x - C, y - C); ang = math.atan2(y - C, x - C)
            t = max(0, min(1, (d - r_in) / (r_out - r_in)))
            shine = 0.5 + 0.5 * math.cos(ang + 2.3)          # light from the top-left
            k = max(0, min(1, 0.25 + 0.75 * shine * (1 - abs(t - 0.5) * 1.2)))
            px[x, y] = tuple(int(b[i] + (a[i] - b[i]) * k) for i in range(3))
    return img

def arc_text(canvas, text, font, radius, centre_deg, bottom=False, fill=GOLD_HI, spacing=1.0):
    widths = [font.getlength(ch) * spacing for ch in text]; total = sum(widths)
    span = total / radius                                  # radians covered
    a = math.radians(centre_deg) + (span / 2 if bottom else -span / 2)
    for ch, w in zip(text, widths):
        step = w / radius; mid = a + (-step / 2 if bottom else step / 2)
        g = Image.new("RGBA", (int(w * 2) + 40, font.size * 2), (0, 0, 0, 0))
        ImageDraw.Draw(g).text((g.width / 2, g.height / 2), ch, font=font, fill=fill, anchor="mm")
        rot = -math.degrees(mid) - (90 if not bottom else -90)
        g = g.rotate(rot, resample=Image.BICUBIC, expand=True)
        x = C + radius * math.cos(mid) - g.width / 2; y = C + radius * math.sin(mid) - g.height / 2
        canvas.alpha_composite(g, (int(x), int(y)))
        a += -step if bottom else step

coin = Image.new("RGBA", (S, S), (0, 0, 0, 0))
coin.paste(radial(440, 505, GOLD_HI, GOLD_LO), (0, 0), disc(505))                 # outer rim
d = ImageDraw.Draw(coin)
for i in range(180):                                                                # milled edge
    ang = i * 2 * math.pi / 180
    d.line([(C + 492 * math.cos(ang), C + 492 * math.sin(ang)), (C + 505 * math.cos(ang), C + 505 * math.sin(ang))], fill=GOLD_LO + (255,), width=2)
coin.paste(Image.new("RGB", (S, S), BAND), (0, 0), disc(440))                      # text band
d.ellipse((C - 440, C - 440, C + 440, C + 440), outline=GOLD_HI + (255,), width=3)

photo = Image.open(SRC).convert("RGB").crop((CX - CR, CY - CR, CX + CR, CY + CR)).resize((740, 740), Image.LANCZOS)
photo = ImageEnhance.Color(photo).enhance(0.8)
warm = Image.new("RGB", photo.size, (255, 170, 90)); photo = Image.blend(photo, warm, 0.10)
vig = Image.new("L", photo.size, 0); ImageDraw.Draw(vig).ellipse((40, 40, 700, 700), fill=255)
photo = Image.composite(photo, Image.blend(photo, Image.new("RGB", photo.size, BAND), 0.55), vig.filter(ImageFilter.GaussianBlur(60)))
coin.paste(photo, (int(C - 370), int(C - 370)), disc(370).crop((int(C - 370), int(C - 370), int(C + 370), int(C + 370))))
d.ellipse((C - 372, C - 372, C + 372, C + 372), outline=GOLD_HI + (255,), width=5)

arc_text(coin, "RIP  PUNCH", ImageFont.truetype(SERIF, 58), 406, -90, spacing=1.25)
arc_text(coin, "パンチくん  2025 – 2026", ImageFont.truetype(JP, 40), 406, 90, bottom=True, spacing=1.08)
for deg in (180, 0):                                                                # two stars between the texts
    x, y = C + 406 * math.cos(math.radians(deg)), C + 406 * math.sin(math.radians(deg))
    d.text((x, y), "✦", font=ImageFont.truetype("C:/Windows/Fonts/seguisym.ttf", 34), fill=GOLD_HI, anchor="mm")

coin.save("web/public/punch/coin.png")
coin.resize((256, 256), Image.LANCZOS).save("web/public/punch/coin-256.png")      # wallet / token-list size
coin.resize((64, 64), Image.LANCZOS).save("web/src/app/icon.png")                   # favicon
print("ok")
