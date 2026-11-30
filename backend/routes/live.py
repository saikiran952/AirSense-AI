
import requests
from datetime import datetime
from flask import Blueprint, jsonify

from config import Config
from database.db import get_db_connection


live_bp = Blueprint("live", __name__, url_prefix="/api/live")


# Fallback coordinates if database coordinates are missing
CITY_COORDINATES = {
    "Chennai": {
        "latitude": 13.0827,
        "longitude": 80.2707
    },
    "Bengaluru": {
        "latitude": 12.9716,
        "longitude": 77.5946
    },
    "Delhi": {
        "latitude": 28.6139,
        "longitude": 77.2090
    },
    "Hyderabad": {
        "latitude": 17.3850,
        "longitude": 78.4867
    }
}


def get_aqi_category(aqi):
    """Calculate category using the US AQI scale."""

    if aqi is None:
        return "Unavailable"
    elif aqi <= 50:
        return "Good"
    elif aqi <= 100:
        return "Moderate"
    elif aqi <= 150:
        return "Unhealthy for Sensitive Groups"
    elif aqi <= 200:
        return "Unhealthy"
    elif aqi <= 300:
        return "Very Unhealthy"
    else:
        return "Hazardous"


def get_city_details(city_name):
    """Get city ID and coordinates from MySQL."""

    connection = get_db_connection()

    try:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT id, city_name, state, latitude, longitude
                FROM cities
                WHERE LOWER(city_name) = LOWER(%s)
                LIMIT 1
                """,
                (city_name,)
            )

            city = cursor.fetchone()

            if not city:
                return None

            fallback = CITY_COORDINATES.get(city["city_name"])

            latitude = city["latitude"]
            longitude = city["longitude"]

            if latitude is None or longitude is None:
                if not fallback:
                    return None

                latitude = fallback["latitude"]
                longitude = fallback["longitude"]

            return {
                "id": city["id"],
                "name": city["city_name"],
                "state": city["state"],
                "latitude": float(latitude),
                "longitude": float(longitude)
            }

    finally:
        connection.close()


def fetch_open_meteo_data(city):
    """Fetch current air quality from Open-Meteo."""

    params = {
        "latitude": city["latitude"],
        "longitude": city["longitude"],
        "current": (
            "us_aqi,"
            "pm10,"
            "pm2_5,"
            "carbon_monoxide,"
            "nitrogen_dioxide,"
            "sulphur_dioxide,"
            "ozone"
        ),
        "timezone": "Asia/Kolkata"
    }

    response = requests.get(
        Config.OPEN_METEO_API_URL,
        params=params,
        timeout=(10, 30)
    )

    response.raise_for_status()

    result = response.json()
    current = result.get("current")

    if not current:
        raise ValueError("Open-Meteo did not return current readings.")

    return {
        "time": current.get("time"),
        "interval": current.get("interval"),
        "aqi": current.get("us_aqi"),
        "aqi_category": get_aqi_category(current.get("us_aqi")),
        "pm25": current.get("pm2_5"),
        "pm10": current.get("pm10"),
        "co": current.get("carbon_monoxide"),
        "no2": current.get("nitrogen_dioxide"),
        "so2": current.get("sulphur_dioxide"),
        "o3": current.get("ozone"),
        "source": "OPEN_METEO",
        "aqi_scale": "US AQI",
        "units": result.get("current_units", {})
    }


def save_live_reading(city_id, data):
    """Save or update a live reading in MySQL."""

    if not data.get("time"):
        raise ValueError("Reading timestamp is missing.")

    recorded_at = datetime.strptime(
        data["time"],
        "%Y-%m-%dT%H:%M"
    )

    connection = get_db_connection()

    try:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO air_quality_readings (
                    city_id,
                    recorded_at,
                    aqi,
                    aqi_category,
                    pm25,
                    pm10,
                    co,
                    no2,
                    so2,
                    o3,
                    temperature,
                    humidity,
                    source
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, NULL, NULL, %s
                )
                ON DUPLICATE KEY UPDATE
                    aqi = VALUES(aqi),
                    aqi_category = VALUES(aqi_category),
                    pm25 = VALUES(pm25),
                    pm10 = VALUES(pm10),
                    co = VALUES(co),
                    no2 = VALUES(no2),
                    so2 = VALUES(so2),
                    o3 = VALUES(o3)
                """,
                (
                    city_id,
                    recorded_at,
                    data["aqi"],
                    data["aqi_category"],
                    data["pm25"],
                    data["pm10"],
                    data["co"],
                    data["no2"],
                    data["so2"],
                    data["o3"],
                    data["source"]
                )
            )

    finally:
        connection.close()


def get_city_live_reading(city_name):
    """Fetch and save current readings for one city."""

    city = get_city_details(city_name)

    if not city:
        raise ValueError(
            f"{city_name} was not found in the cities database."
        )

    data = fetch_open_meteo_data(city)

    save_live_reading(city["id"], data)

    return {
        "city": city["name"],
        "state": city["state"],
        "latitude": city["latitude"],
        "longitude": city["longitude"],
        **data
    }


@live_bp.route("/<string:city_name>", methods=["GET"])
def get_live_data(city_name):
    """Get live air quality for a selected city."""

    try:
        data = get_city_live_reading(city_name)

        return jsonify({
            "status": "success",
            "message": "Live air quality fetched successfully.",
            "data": data
        }), 200

    except ValueError as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 404

    except requests.RequestException as error:
        return jsonify({
            "status": "error",
            "message": "Unable to connect to Open-Meteo.",
            "details": str(error)
        }), 502

    except Exception as error:
        return jsonify({
            "status": "error",
            "message": "Unable to fetch live air quality.",
            "details": str(error)
        }), 500


@live_bp.route("/refresh", methods=["POST"])
def refresh_live_data():
    """Refresh live readings for all four cities."""

    results = []

    for city_name in CITY_COORDINATES.keys():
        try:
            data = get_city_live_reading(city_name)

            results.append({
                "city": city_name,
                "status": "success",
                "aqi": data["aqi"],
                "category": data["aqi_category"],
                "time": data["time"]
            })

        except Exception as error:
            results.append({
                "city": city_name,
                "status": "failed",
                "message": str(error)
            })

    successful = sum(
        1 for item in results
        if item["status"] == "success"
    )

    return jsonify({
        "status": "success" if successful == 4 else "partial",
        "message": f"{successful} of 4 cities refreshed successfully.",
        "aqi_scale": "US AQI",
        "source": "Open-Meteo",
        "results": results
    }), 200 if successful == 4 else 207
