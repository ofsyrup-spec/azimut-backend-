import sys, re
import pytesseract
from PIL import Image

pytesseract.pytesseract.tesseract_cmd = r'C:\Program Files\Tesseract-OCR\tesseract.exe'
img_path = sys.argv[1]
img = Image.open(img_path).convert('L')

try:
    osd = pytesseract.image_to_osd(img)
    angle = int(re.search(r'Rotate: (\d+)', osd).group(1))
    if angle in [90, 180, 270]:
        img = img.rotate(-angle, expand=True)
except Exception:
    img = img.rotate(180, expand=True)

data = pytesseract.image_to_data(img, lang='ita', output_type=pytesseract.Output.DICT)
lines = []
current_line = []
last_y = -1

for i in range(len(data['text'])):
    word = data['text'][i].strip()
    if not word: continue
    y = data['top'][i]
    if last_y != -1 and abs(y - last_y) > 15:
        if current_line: lines.append(" ".join(current_line))
        current_line = []
    current_line.append(word)
    last_y = y
if current_line: lines.append(" ".join(current_line))

print("=== TESTO LETTO DALL'OCR ===")
for i, line in enumerate(lines):
    print(f"[{i}] {line}")
