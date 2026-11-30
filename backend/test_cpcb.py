
import requests
from config import Config

url = Config.CPCB_API_URL
key = (Config.CPCB_API_KEY or "").strip()

if not key:
    print("API KEY NOT CONFIGURED")
    raise SystemExit

session = requests.Session()
session.trust_env = False

try:
    response = session.get(
        url,
        params={
            "api-key": key,
            "format": "json",
            "limit": 1,
            "offset": 0
        },
        headers={"Accept": "application/json"},
        timeout=(15, 30)
    )

    print("HTTP STATUS:", response.status_code)
    print("RETRY AFTER:", response.headers.get("Retry-After"))

    if response.status_code == 200:
        data = response.json()
        print("API REQUEST SUCCESSFUL")
        print("Records:", len(data.get("records", [])))

    elif response.status_code == 429:
        print("RATE LIMIT: Wait before retrying.")

    elif response.status_code in (401, 403):
        print("API KEY REJECTED OR ACCESS DENIED")

    else:
        print("API ERROR:", response.text[:500])

except requests.exceptions.Timeout:
    print("API TIMEOUT: Provider did not respond in time.")

except requests.exceptions.RequestException as error:
    print("CONNECTION ERROR:", str(error))
