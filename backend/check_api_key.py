
from config import Config

key = (Config.CPCB_API_KEY or "").strip()

print("API key loaded:", bool(key))
print("API key length:", len(key))
print("API key has whitespace:", key != (Config.CPCB_API_KEY or ""))

if key:
    print("SUCCESS: API key is configured.")
else:
    print("ERROR: API key is empty.")
