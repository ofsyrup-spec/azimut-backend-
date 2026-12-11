import sys, json
import universal_doc_reader as udr

image_path = sys.argv[1]
result = udr.read(image_path)
data = result.to_dict()

print("=== KEYS ===")
print(list(data.keys()))
print("\n=== METADATA FIELDS ===")
print(json.dumps(data.get("metadata_fields", []), indent=2, ensure_ascii=False))
print("\n=== KEY VALUE PAIRS ===")
print(json.dumps(data.get("key_value_pairs", []), indent=2, ensure_ascii=False))
print("\n=== TABLES (prime 2) ===")
print(json.dumps(data.get("tables", [])[:2], indent=2, ensure_ascii=False))
print("\n=== RAW TEXT (primi 4000 caratteri) ===")
print(str(data.get("text", ""))[:4000])
