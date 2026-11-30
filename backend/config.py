
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ENV_FILE = BASE_DIR / ".env"

load_dotenv(dotenv_path=ENV_FILE, override=True)


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "development-only-secret")

    # MySQL Database
    DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
    DB_USER = os.getenv("DB_USER", "root")
    DB_PASSWORD = os.getenv("DB_PASSWORD", "")
    DB_NAME = os.getenv("DB_NAME", "airsense_ai")
    DB_PORT = int(os.getenv("DB_PORT", "3306"))

    # Open-Meteo Air Quality API (no API key required)
    OPEN_METEO_API_URL = os.getenv(
        "OPEN_METEO_API_URL",
        "https://air-quality-api.open-meteo.com/v1/air-quality"
    )

    DEBUG = os.getenv("DEBUG", "True").lower() == "true"
