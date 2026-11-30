
import argparse
import time
from pathlib import Path

import pandas as pd
import requests


BASE_DIR = Path(__file__).resolve().parent

OUTPUT_DIR = BASE_DIR / "datasets"
OUTPUT_FILE = OUTPUT_DIR / "open_meteo_four_cities_daily.csv"

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

CITIES = {
    "Chennai": (13.0827, 80.2707),
    "Bengaluru": (12.9716, 77.5946),
    "Delhi": (28.6139, 77.2090),
    "Hyderabad": (17.3850, 78.4867),
}

HOURLY_VARIABLES = [
    "us_aqi",
    "pm2_5",
    "pm10",
    "carbon_monoxide",
    "nitrogen_monoxide",
    "nitrogen_dioxide",
    "sulphur_dioxide",
    "ozone",
]

RENAME_COLUMNS = {
    "pm2_5": "PM2.5",
    "pm10": "PM10",
    "carbon_monoxide": "CO",
    "nitrogen_monoxide": "NO",
    "nitrogen_dioxide": "NO2",
    "sulphur_dioxide": "SO2",
    "ozone": "O3",
    "us_aqi": "AQI",
}


def fetch_city_data(city_name, latitude, longitude, start_date, end_date):
    print(f"\nFetching {city_name}...")

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": ",".join(HOURLY_VARIABLES),
        "start_date": start_date,
        "end_date": end_date,
        "timezone": "Asia/Kolkata",
    }

    response = requests.get(
        API_URL,
        params=params,
        timeout=(15, 120),
    )

    if response.status_code != 200:
        raise RuntimeError(
            f"{city_name}: API returned HTTP "
            f"{response.status_code}: {response.text[:500]}"
        )

    result = response.json()

    if result.get("error"):
        raise RuntimeError(
            f"{city_name}: {result.get('reason', 'Unknown API error')}"
        )

    hourly = result.get("hourly")

    if not hourly or not hourly.get("time"):
        raise RuntimeError(
            f"{city_name}: No hourly historical data returned."
        )

    frame = pd.DataFrame(hourly)

    if "us_aqi" not in frame.columns:
        raise RuntimeError(
            f"{city_name}: Open-Meteo did not return hourly US AQI."
        )

    frame["time"] = pd.to_datetime(
        frame["time"],
        errors="coerce",
    )

    frame = frame.dropna(subset=["time"])

    frame["Date"] = frame["time"].dt.date

    numeric_columns = [
        column for column in HOURLY_VARIABLES
        if column in frame.columns
    ]

    for column in numeric_columns:
        frame[column] = pd.to_numeric(
            frame[column],
            errors="coerce",
        )

    # Keep daily records with at least 18 valid hourly AQI readings.
    daily = frame.groupby("Date").agg(
        {column: "mean" for column in numeric_columns}
    )

    valid_hours = (
        frame.groupby("Date")["us_aqi"]
        .count()
        .rename("valid_aqi_hours")
    )

    daily = daily.join(valid_hours)

    daily = daily[
        (daily["valid_aqi_hours"] >= 18)
        & daily["us_aqi"].notna()
    ].copy()

    daily = daily.reset_index()

    daily["City"] = city_name
    daily["Date"] = pd.to_datetime(daily["Date"])

    daily = daily.rename(columns=RENAME_COLUMNS)

    output_columns = [
        "City",
        "Date",
        "AQI",
        "PM2.5",
        "PM10",
        "CO",
        "NO",
        "NO2",
        "SO2",
        "O3",
    ]

    for column in output_columns:
        if column not in daily.columns:
            daily[column] = None

    daily = daily[output_columns]

    print(f"{city_name}: {len(daily)} daily records")

    if not daily.empty:
        print(
            "Date range:",
            daily["Date"].min().date(),
            "to",
            daily["Date"].max().date(),
        )

    return daily


def main():
    parser = argparse.ArgumentParser(
        description="Download Open-Meteo historical air quality data."
    )

    parser.add_argument(
        "--start",
        default="2025-01-01",
        help="Start date (YYYY-MM-DD)",
    )

    parser.add_argument(
        "--end",
        default=(pd.Timestamp.now(tz="Asia/Kolkata").date()
                 - pd.Timedelta(days=1)).isoformat(),
        help="End date (YYYY-MM-DD)",
    )

    args = parser.parse_args()

    start = pd.to_datetime(args.start, errors="raise")
    end = pd.to_datetime(args.end, errors="raise")

    if start > end:
        raise ValueError("Start date must be before end date.")

    print("--------------------------------------")
    print("AirSense AI - OPEN-METEO DATA DOWNLOAD")
    print("--------------------------------------")
    print("Start:", start.date())
    print("End:", end.date())

    all_data = []

    for city_name, coordinates in CITIES.items():
        latitude, longitude = coordinates

        city_data = fetch_city_data(
            city_name,
            latitude,
            longitude,
            start.date().isoformat(),
            end.date().isoformat(),
        )

        if not city_data.empty:
            all_data.append(city_data)

        time.sleep(1)

    if not all_data:
        raise RuntimeError(
            "No usable data was collected for any city."
        )

    final_data = pd.concat(
        all_data,
        ignore_index=True,
    )

    final_data = final_data.sort_values(
        ["City", "Date"]
    ).reset_index(drop=True)

    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    final_data.to_csv(
        OUTPUT_FILE,
        index=False,
    )

    print("\n--------------------------------------")
    print("DATA DOWNLOAD COMPLETED")
    print("--------------------------------------")
    print("Total daily records:", len(final_data))
    print("Cities:", sorted(final_data["City"].unique()))
    print("Saved:", OUTPUT_FILE)

    print("\nRecords per city:")
    print(final_data.groupby("City").size())

    print("\nAQI summary:")
    print(final_data.groupby("City")["AQI"].describe())


if __name__ == "__main__":
    main()
