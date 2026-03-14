"""Inspect Punch Time Excel structure"""
import io
import sys
sys.path.insert(0, '.')

try:
    import msoffcrypto
    import pandas as pd
except ImportError:
    print("Run: pip install msoffcrypto-tool openpyxl pandas")
    sys.exit(1)

path = r"C:\Users\khale\Downloads\Punch Time(20251201-20251229).xlsx"
password = "Tasaheal@1992"

decrypted = io.BytesIO()
with open(path, "rb") as f:
    office = msoffcrypto.OfficeFile(f)
    office.load_key(password=password)
    office.decrypt(decrypted)
decrypted.seek(0)

xl = pd.ExcelFile(decrypted)
out = []
out.append("Sheets: " + str(xl.sheet_names))
for sheet in xl.sheet_names:
    decrypted.seek(0)
    df = pd.read_excel(decrypted, sheet_name=sheet, header=None)
    decrypted.seek(0)
    df2 = pd.read_excel(decrypted, sheet_name=sheet)
    out.append(f"\n=== Sheet: {sheet} ===")
    out.append(f"Shape: {df.shape}")
    out.append("Columns (header row): " + str(list(df2.columns)))
    out.append("First row raw: " + str(list(df.iloc[0])))
    out.append("Second row raw: " + str(list(df.iloc[1])))
    # Save to file to avoid console encoding
    with open("scripts/punch_structure.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(out))
        f.write("\n\n--- DataFrame head ---\n")
        f.write(df2.head(20).to_string())
print("Done. See scripts/punch_structure.txt")
