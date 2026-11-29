"""Logo de Konpify (bolsa roja con la K blanca): quita el fondo negro, el humo y la
marca de agua de la imagen original y genera el logo y los iconos.

Uso: python3 -I scripts/marca/limpiar-logo.py brand/original/logo-bolsa-roja-con-humo.jpg .

1. Silueta: píxeles de rojo dominante (también el rojo oscurecido por el humo),
   rellena por dentro; la cara frontal se completa con su envolvente convexa.
2. La K: blanco o gris sin dominancia roja dentro de la bolsa; se pinta en blanco.
3. El rojo bajo el humo se sustituye por un ajuste suave del color de cada cara,
   calculado solo con los píxeles limpios.
Necesita numpy, opencv-python y Pillow.
"""
import sys
from pathlib import Path

import numpy as np, cv2
from PIL import Image

img = cv2.imread(sys.argv[1])
f = img.astype(np.float32); b, g, r = f[:, :, 0], f[:, :, 1], f[:, :, 2]
h, w = r.shape; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
lum = 0.299 * r + 0.587 * g + 0.114 * b
ratio = g / np.maximum(r, 1)

# 1. Silueta: lo rojo dominante (también el rojo oscurecido por el humo), relleno por dentro.
rojizo = ((r > 40) & (r - g > 30) & (r > 2.2 * g)).astype(np.uint8) * 255
rojizo = cv2.morphologyEx(rojizo, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(rojizo)
cuerpo = (lab == np.argmax(st[1:, 4]) + 1).astype(np.uint8) * 255
ff = cuerpo.copy(); cv2.floodFill(ff, np.zeros((h + 2, w + 2), np.uint8), (0, 0), 255)
huecos = cv2.bitwise_not(ff); huecos[:290, :] = 0  # no rellenar el hueco de las asas
sil = cv2.bitwise_or(cuerpo, huecos)
sil = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0

pliegue = 287 + (yy - 280) * (13 / 600)
# La cara frontal es un cuadrilátero: su envolvente convexa recupera la esquina que tapaba el humo.
frente0 = (sil & (xx > pliegue) & (yy >= 283)).astype(np.uint8)
pts = cv2.findNonZero(frente0)
casco = np.zeros((h, w), np.uint8); cv2.fillConvexPoly(casco, cv2.convexHull(pts), 1)
sil = sil | (casco > 0)

# 2. La K: blanco o gris (sin dominancia roja) dentro de la bolsa.
k = (sil & (lum > 60) & (r < 1.6 * g + 20) & (yy > 300)).astype(np.uint8) * 255
n, lab, st, _ = cv2.connectedComponentsWithStats(k)
k = (lab == np.argmax(st[1:, 4]) + 1).astype(np.uint8) * 255
k = cv2.morphologyEx(k, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
k = cv2.morphologyEx(k, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
ff = k.copy(); cv2.floodFill(ff, np.zeros((h + 2, w + 2), np.uint8), (0, 0), 255)
k = cv2.bitwise_or(k, cv2.bitwise_not(ff)) > 0
kd = cv2.dilate(k.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0

# 3. El rojo de cada cara: ajuste suave sobre los píxeles limpios; se usa solo donde hubo humo.
interior = cv2.erode(sil.astype(np.uint8), np.ones((13, 13), np.uint8)) > 0
frente = sil & (xx > pliegue + 4) & (yy >= 283)
lateral = sil & (xx < pliegue - 4) & (yy >= 283)

def rasgos(x, y, grado):
    x = (x - 512) / 512; y = (y - 512) / 512
    return np.stack([x ** (i - j) * y ** j for i in range(grado + 1) for j in range(i + 1)], -1)

pred = f.copy()
for cara, grado, umbral in ((frente, 1, 125), (lateral, 2, 95)):
    limpio = cara & interior & ~kd & (ratio < 0.08) & (r > umbral)
    X = rasgos(xx[limpio], yy[limpio], grado)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(X, f[:, :, c][limpio], rcond=None)
        valores = f[:, :, c][limpio]
        P = np.clip(rasgos(xx[cara], yy[cara], grado) @ coef, np.percentile(valores, 2), np.percentile(valores, 98))
        pred[:, :, c][cara] = P
sucio = sil & ~k & (yy >= 283) & ((ratio > 0.085) | (r < pred[:, :, 2] * 0.9) | ~interior)
peso = cv2.GaussianBlur(sucio.astype(np.float32), (0, 0), 2.5)
peso = np.where(sil & (yy >= 283) & ~k, np.maximum(peso, sucio), 0)[..., None]
rgb = f * (1 - peso) + pred * peso

# 4. K en blanco limpio, bordes suaves y recorte.
ka = cv2.GaussianBlur(k.astype(np.float32), (0, 0), 0.8)[..., None]
rgb = rgb * (1 - ka) + 252 * ka
alfa = cv2.GaussianBlur(sil.astype(np.float32), (0, 0), 0.8)
# Halo: en el borde, los píxeles oscuros son fondo negro mezclado; se vuelven transparentes.
borde = sil & ~(cv2.erode(sil.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
alfa = np.where(borde, alfa * np.clip((r - 35) / 50, 0, 1), alfa)
rgba = np.dstack([rgb[:, :, ::-1], alfa * 255]).clip(0, 255).astype(np.uint8)
ys, xs = np.where(alfa > 0.03)
m = int(max(np.ptp(xs), np.ptp(ys)) * 0.03)
rgba = rgba[max(0, ys.min() - m): ys.max() + m, max(0, xs.min() - m): xs.max() + m]
logo = Image.fromarray(rgba, "RGBA")
raiz = Path(sys.argv[2])
(raiz / "public/marca").mkdir(parents=True, exist_ok=True)
logo.save(raiz / "brand/konpify-logo.png", optimize=True)
logo.save(raiz / "public/marca/konpify-logo.png", optimize=True)

# Icono cuadrado, transparente, con la bolsa centrada.
lado = max(logo.size)
cuadrado = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
cuadrado.paste(logo, ((lado - logo.width) // 2, (lado - logo.height) // 2), logo)
cuadrado.resize((192, 192), Image.LANCZOS).save(raiz / "public/marca/konpify-icono-192.png", optimize=True)
cuadrado.resize((512, 512), Image.LANCZOS).save(raiz / "src/app/icon.png", optimize=True)
cuadrado.resize((64, 64), Image.LANCZOS).save(raiz / "src/app/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

# Apple no admite transparencia: fondo negro de la marca (#161616) y aire alrededor.
apple = Image.new("RGBA", (180, 180), (22, 22, 22, 255))
peq = cuadrado.resize((140, 140), Image.LANCZOS)
apple.paste(peq, (20, 20), peq)
apple.convert("RGB").save(raiz / "src/app/apple-icon.png", optimize=True)
