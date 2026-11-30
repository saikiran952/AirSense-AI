
import os
import requests

from datetime import datetime
from flask import Blueprint, jsonify, request

from database.db import get_db_connection


# --------------------------------------------------
# BLUEPRINT CONFIGURATION
# --------------------------------------------------

historical_bp = Blueprint(
    "historical",
    __name__,
    url_prefix="/api/historical"
)

XKDR_API_URL = "https://airquality.xkdr.org/v1/measurements"

SUPPORTED_CITIES = [
    "Chennai",
    "Bengaluru",
    "Delhi",
    "Hyderabad"
]

SUPPORTED_POLLUTANTS = [
    "PM2.5",
    "PM10",
    "NO2",
    "SO2",
    "CO",
    "O3"
]

SOURCE_NAME = "XKDR India Air Quality Database"


# --------------------------------------------------
# COMMON VALIDATION
# --------------------------------------------------

def validate_dates(start_date, end_date):
    try:
        start = datetime.strptime(start_date, "%Y-%m-%d").date()
        end = datetime.strptime(end_date, "%Y-%m-%d").date()

        return end >= start

    except (ValueError, TypeError):
        return False


def validate_city_pollutant(city, pollutant):
    if city not in SUPPORTED_CITIES:
        return False, "Unsupported city"

    if pollutant not in SUPPORTED_POLLUTANTS:
        return False, "Unsupported pollutant"

    return True, None


# --------------------------------------------------
# FETCH DATA FROM XKDR
# --------------------------------------------------

def fetch_xkdr_data(
    city,
    pollutant,
    start,
    end,
    aggregation,
    limit
):
    api_key = os.getenv("XKDR_API_KEY")

    if not api_key:
        raise ValueError("XKDR_API_KEY is not configured")

    params = {
        "city": city,
        "parameter": pollutant,
        "start": start,
        "end": end,
        "agg": aggregation,
        "limit": limit,
        "format": "json"
    }

    headers = {
        "Authorization": f"Bearer {api_key}"
    }

    response = requests.get(
        XKDR_API_URL,
        params=params,
        headers=headers,
        timeout=45
    )

    response.raise_for_status()

    result = response.json()

    if not isinstance(result.get("data"), list):
        raise ValueError("Unexpected response format from XKDR")

    return result


# --------------------------------------------------
# SAVE HISTORICAL DATA INTO MYSQL
# --------------------------------------------------

def save_historical_records(city, records):

    connection = get_db_connection()
    cursor = connection.cursor()

    processed = 0
    skipped = 0

    try:
        cursor.execute(
            """
            SELECT id
            FROM cities
            WHERE city_name = %s
            LIMIT 1
            """,
            (city,)
        )

        city_record = cursor.fetchone()

        if not city_record:
            raise ValueError(
                f"{city} not found in cities table"
            )

        city_id = city_record["id"]

        insert_query = """
            INSERT INTO historical_air_quality (
                city_id,
                station_id,
                parameter_name,
                period_start,
                mean_value,
                min_value,
                max_value,
                sample_count,
                unit,
                source
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s
            )
            ON DUPLICATE KEY UPDATE
                mean_value = VALUES(mean_value),
                min_value = VALUES(min_value),
                max_value = VALUES(max_value),
                sample_count = VALUES(sample_count),
                unit = VALUES(unit),
                source = VALUES(source)
        """

        for record in records:
            try:
                period_start = datetime.fromisoformat(
                    record["period_start"]
                )

                cursor.execute(
                    insert_query,
                    (
                        city_id,
                        record.get("station_id"),
                        record.get("parameter_name"),
                        period_start,
                        record.get("mean"),
                        record.get("min"),
                        record.get("max"),
                        record.get("n"),
                        record.get("unit"),
                        SOURCE_NAME
                    )
                )

                processed += 1

            except (KeyError, TypeError, ValueError):
                skipped += 1

        return {
            "city": city,
            "processed_rows": processed,
            "skipped_rows": skipped
        }

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# API 1: FETCH HISTORICAL DATA FROM XKDR
# GET /api/historical/data
# --------------------------------------------------

@historical_bp.route("/data", methods=["GET"])
def get_historical_data():

    city = request.args.get("city", "Chennai").strip()
    pollutant = request.args.get("parameter", "PM2.5").strip()
    start_date = request.args.get("start", "2024-01-01")
    end_date = request.args.get("end", "2024-01-01")

    aggregation = request.args.get(
        "agg", "hourly"
    ).strip().lower()

    try:
        limit = int(request.args.get("limit", 1000))
    except ValueError:
        return jsonify({
            "status": "error",
            "message": "limit must be a number"
        }), 400

    valid, error = validate_city_pollutant(
        city, pollutant
    )

    if not valid:
        return jsonify({
            "status": "error",
            "message": error
        }), 400

    if aggregation not in ["hourly", "daily", "monthly"]:
        return jsonify({
            "status": "error",
            "message": "Invalid aggregation"
        }), 400

    if limit < 1 or limit > 10000:
        return jsonify({
            "status": "error",
            "message": "limit must be between 1 and 10000"
        }), 400

    if not validate_dates(start_date, end_date):
        return jsonify({
            "status": "error",
            "message": "Invalid date range. Use YYYY-MM-DD."
        }), 400

    try:
        result = fetch_xkdr_data(
            city,
            pollutant,
            start_date,
            end_date,
            aggregation,
            limit
        )

        return jsonify({
            "status": "success",
            "source": SOURCE_NAME,
            "data_type": "historical",
            "city": city,
            "parameter": pollutant,
            "meta": result.get("meta", {}),
            "data": result.get("data", [])
        }), 200

    except requests.exceptions.Timeout:
        return jsonify({
            "status": "error",
            "message": "Historical API request timed out"
        }), 504

    except requests.exceptions.RequestException as error:
        return jsonify({
            "status": "error",
            "message": "Historical provider connection failed",
            "details": str(error)
        }), 502

    except ValueError as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500


# --------------------------------------------------
# API 2: IMPORT HISTORICAL DATA INTO MYSQL
# POST /api/historical/import
# --------------------------------------------------

@historical_bp.route("/import", methods=["POST"])
def import_historical_data():

    body = request.get_json(silent=True) or {}

    city = body.get("city")
    cities = [city] if city else SUPPORTED_CITIES

    pollutant = body.get("parameter", "PM2.5")
    start_date = body.get("start", "2024-01-01")
    end_date = body.get("end", "2024-01-01")

    aggregation = body.get(
        "agg", "hourly"
    ).lower()

    try:
        limit = int(body.get("limit", 1000))
    except (ValueError, TypeError):
        return jsonify({
            "status": "error",
            "message": "limit must be a number"
        }), 400

    if any(item not in SUPPORTED_CITIES for item in cities):
        return jsonify({
            "status": "error",
            "message": "Unsupported city",
            "supported_cities": SUPPORTED_CITIES
        }), 400

    if pollutant not in SUPPORTED_POLLUTANTS:
        return jsonify({
            "status": "error",
            "message": "Unsupported pollutant"
        }), 400

    if aggregation not in ["hourly", "daily", "monthly"]:
        return jsonify({
            "status": "error",
            "message": "Invalid aggregation"
        }), 400

    if limit < 1 or limit > 10000:
        return jsonify({
            "status": "error",
            "message": "limit must be between 1 and 10000"
        }), 400

    if not validate_dates(start_date, end_date):
        return jsonify({
            "status": "error",
            "message": "Invalid date range"
        }), 400

    results = []

    for selected_city in cities:

        try:
            api_result = fetch_xkdr_data(
                selected_city,
                pollutant,
                start_date,
                end_date,
                aggregation,
                limit
            )

            records = api_result.get("data", [])

            save_result = save_historical_records(
                selected_city,
                records
            )

            results.append({
                **save_result,
                "truncated": api_result.get(
                    "meta", {}
                ).get("truncated", False),
                "source": SOURCE_NAME
            })

        except requests.exceptions.RequestException as error:
            results.append({
                "city": selected_city,
                "status": "error",
                "message": str(error)
            })

        except Exception as error:
            results.append({
                "city": selected_city,
                "status": "error",
                "message": str(error)
            })

    success_count = sum(
        1 for item in results
        if "processed_rows" in item
    )

    return jsonify({
        "status": (
            "success"
            if success_count == len(cities)
            else "partial"
        ),
        "message": "Historical import completed",
        "parameter": pollutant,
        "start": start_date,
        "end": end_date,
        "aggregation": aggregation,
        "results": results
    }), 200


# --------------------------------------------------
# API 3: GET STORED HISTORICAL DATA FROM MYSQL
# GET /api/historical/stored
# --------------------------------------------------

@historical_bp.route("/stored", methods=["GET"])
def get_stored_historical_data():

    city = request.args.get("city", "Chennai").strip()
    pollutant = request.args.get("parameter", "PM2.5").strip()

    start_date = request.args.get(
        "start", "2024-01-01"
    ).strip()

    end_date = request.args.get(
        "end", "2024-01-01"
    ).strip()

    station = request.args.get(
        "station", ""
    ).strip()

    try:
        limit = int(request.args.get("limit", 5000))
    except ValueError:
        return jsonify({
            "status": "error",
            "message": "limit must be a number"
        }), 400

    valid, error = validate_city_pollutant(
        city, pollutant
    )

    if not valid:
        return jsonify({
            "status": "error",
            "message": error
        }), 400

    if limit < 1 or limit > 10000:
        return jsonify({
            "status": "error",
            "message": "limit must be between 1 and 10000"
        }), 400

    if not validate_dates(start_date, end_date):
        return jsonify({
            "status": "error",
            "message": "Invalid date range. Use YYYY-MM-DD."
        }), 400

    connection = None

    try:
        connection = get_db_connection()

        with connection.cursor() as cursor:

            sql = """
                SELECT
                    c.city_name,
                    h.station_id,
                    h.parameter_name,
                    h.period_start,
                    h.mean_value,
                    h.min_value,
                    h.max_value,
                    h.sample_count,
                    h.unit,
                    h.source
                FROM historical_air_quality h
                JOIN cities c ON c.id = h.city_id
                WHERE c.city_name = %s
                  AND h.parameter_name = %s
                  AND h.period_start >= %s
                  AND h.period_start < DATE_ADD(
                      %s, INTERVAL 1 DAY
                  )
            """

            params = [
                city,
                pollutant,
                start_date,
                end_date
            ]

            if station:
                sql += " AND h.station_id = %s"
                params.append(station)

            sql += """
                ORDER BY h.period_start ASC
                LIMIT %s
            """

            params.append(limit)

            cursor.execute(sql, params)

            rows = cursor.fetchall()

            # Get available stations
            station_sql = """
                SELECT DISTINCT h.station_id
                FROM historical_air_quality h
                JOIN cities c ON c.id = h.city_id
                WHERE c.city_name = %s
                  AND h.parameter_name = %s
                ORDER BY h.station_id
            """

            cursor.execute(
                station_sql,
                (city, pollutant)
            )

            stations = [
                row["station_id"]
                for row in cursor.fetchall()
            ]

        data = []

        for row in rows:
            row["period_start"] = (
                row["period_start"].isoformat()
                if row["period_start"]
                else None
            )

            data.append(row)

        return jsonify({
            "status": "success",
            "source": "MySQL Historical Database",
            "data_type": "historical",
            "city": city,
            "parameter": pollutant,
            "start": start_date,
            "end": end_date,
            "total_records": len(data),
            "stations": stations,
            "data": data
        }), 200

    except Exception as error:
        return jsonify({
            "status": "error",
            "message": "Failed to retrieve stored historical data",
            "details": str(error)
        }), 500

    finally:
        if connection:
            connection.close()
