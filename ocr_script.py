# ocr_script.py
import sys
import json
import re
import pytesseract
from PIL import Image

pytesseract.pytesseract.tesseract_cmd = r'C:\Program Files\Tesseract-OCR\tesseract.exe'

def extract_invoice_data(image_path):
    img = Image.open(image_path).convert('L')
    img = img.rotate(180, expand=True)

    text = pytesseract.image_to_string(img, lang='ita')
    lines_text = [line.strip() for line in text.split('\n') if line.strip()]

    extracted = {
        "invoice_number": None,
        "invoice_date": None,
        "supplier_name": None,
        "client_name": None,
        "lines": [],
    }

    # 1. Data
    for line in lines_text:
        match_date = re.search(r'(\d{2}[-/]\d{2}[-/]\d{4})', line)
        if match_date and not extracted["invoice_date"]:
            extracted["invoice_date"] = match_date.group(1)
            break

    # 2. Fornitore
    for line in lines_text:
        if "CFT" in line.upper() or "SOC. COOP" in line.upper():
            extracted["supplier_name"] = "CFT SOC. COOP"
            break
        if "VISCOCHEM" in line.upper():
            extracted["supplier_name"] = "VISCOCHEM"
            break
        if "ORMALIGHT" in line.upper():
            extracted["supplier_name"] = "ORMALIGHT"
            break

    # 3. Cliente
    for line in lines_text:
        if "azimut" in line.lower():
            extracted["client_name"] = "AZIMUT STORE"
            break

    # 4. Righe articoli
    for line in lines_text:
        if any(x in line.lower() for x in ["cod. articolo", "descrizione", "quantità", "prezzo", "riepiloghi", "totale", "imponibile", "iva", "documento", "allegati", "modalità", "scadenze", "importo", "esigibilità", "bollo"]):
            continue

        # ✅ Pulisci la riga: mantieni solo lettere, numeri, virgole, punti e spazi
        clean_line = re.sub(r'[^A-Za-z0-9\s,\.]', ' ', line)
        clean_line = re.sub(r'\s+', ' ', clean_line).strip()
        
        # ✅ Cerca la UM (PZ, LT, CP, TN, KG, MT, NR, IL, SR)
        um_match = re.search(r'\b(PZ|LT|CP|TN|KG|MT|NR|IL|SR)\b', clean_line, re.IGNORECASE)
        if um_match:
            um = um_match.group(1).upper()
            before_um = clean_line[:um_match.start()].strip()
            after_um = clean_line[um_match.end():].strip()
            
            # Numeri prima della UM (qty e prezzo)
            nums_before = re.findall(r'(\d+[,.]\d+)', before_um)
            # Numeri dopo la UM (IVA e totale)
            nums_after = re.findall(r'(\d+[,.]\d+)', after_um)
            
            if len(nums_before) >= 2:
                nums_positions = [(m.start(), m.group()) for m in re.finditer(r'(\d+[,.]\d+)', before_um)]
                if len(nums_positions) >= 2:
                    desc = before_um[:nums_positions[-2][0]].strip()
                else:
                    desc = before_um[:nums_positions[-1][0]].strip()
                
                desc = re.sub(r'\s+', ' ', desc)
                
                qty = float(nums_before[-2].replace(',', '.'))
                price = float(nums_before[-1].replace(',', '.'))
                
                vat = 22
                total = round(qty * price, 2)
                
                if len(nums_after) >= 2:
                    vat = float(nums_after[0].replace(',', '.'))
                    total = float(nums_after[1].replace(',', '.'))
                elif len(nums_after) == 1:
                    total = float(nums_after[0].replace(',', '.'))
                
                extracted["lines"].append({
                    "product_code": "",
                    "product_name": desc,
                    "quantity": qty,
                    "unit_net_price": price,
                    "vat_rate": int(vat) if vat in [0, 4, 5, 10, 22] else 22,
                    "line_total": total,
                    "unit": um
                })
        else:
            # ✅ Fallback: cerca solo numeri con virgola (es. 2,00 4,92 22,00 9,84)
            nums = re.findall(r'(\d+[,.]\d+)', clean_line)
            if len(nums) >= 4:
                # La descrizione è tutto prima del primo numero
                first_num_pos = clean_line.find(nums[0])
                desc = clean_line[:first_num_pos].strip()
                desc = re.sub(r'\s+', ' ', desc)
                
                qty = float(nums[0].replace(',', '.'))
                price = float(nums[1].replace(',', '.'))
                vat = float(nums[-2].replace(',', '.'))
                total = float(nums[-1].replace(',', '.'))
                
                if desc and len(desc) > 3:
                    extracted["lines"].append({
                        "product_code": "",
                        "product_name": desc,
                        "quantity": qty,
                        "unit_net_price": price,
                        "vat_rate": int(vat) if vat in [0, 4, 5, 10, 22] else 22,
                        "line_total": total,
                        "unit": "PZ"
                    })

    return extracted

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Nessun percorso immagine fornito"}))
        return
    image_path = sys.argv[1]
    try:
        result = extract_invoice_data(image_path)
        print(json.dumps(result, indent=2, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": str(e)}))

if __name__ == "__main__":
    main()