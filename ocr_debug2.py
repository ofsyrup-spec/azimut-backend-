import sys, json
import universal_doc_reader as udr

image_path = sys.argv[1]
result = udr.read(image_path)
data = result.to_dict()

print("=== TUTTE LE TABELLE ===")
for t in data.get("tables", []):
    print("TABLE headers:", t.get("headers"))
    for row in t.get("rows", []):
        print(row.get("row_index"), "->", row.get("cells"))
