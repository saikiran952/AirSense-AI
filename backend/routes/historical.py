
import os
import math
import logging
import requests

from datetime import datetime, date
from flask import Blueprint, jsonify, request

from database.db import get_db_connection


# =========================================================
# CONFIGURATION
# =========================================================

historical_bp = Blueprint(
    "historical",
    __name__,
    url_prefix="/api/historical"
)

logger = logging.getLogger(__name__)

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

SUPPORTED_AGGREGATIONS = [
    "hourly",
    "daily",
    "monthly"
]

SOURCE_NAME = "XKDR India Air Quality Database"

# Smaller batches reduce the size of each MySQL write.
BATCH_SIZE = 25

DEFAULT_LIMIT = 1000
MAX_LIMIT = 10000


# =========================================================
# VALIDATION HELPERS
# =========================================================

def validate_dates(start_date, end_date):

    try:
        start = datetime.strptime(
            start_date, "%Y-%m-%d"
        ).date()

        end = datetime.strptime(
            end_date, "%Y-%m-%d"
        ).date()

        return end >= start

    except (ValueError, TypeError):
        return False


def validate_city_pollutant(city, pollutant):

    if city not in SUPPORTED_CITIES:
        return False, "Unsupported city"

    if pollutant not in SUPPORTED_POLLUTANTS:
        return False, "Unsupported pollutant"

    return True, None


def parse_period_start(value):

    if not value:
        raise ValueError("Missing period_start")

    if isinstance(value, datetime):
        return value.replace(tzinfo=None)

    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())

    value = str(value).strip()

    # Handle ISO timestamps ending in Z.
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"

    parsed = datetime.fromisoformat(value)

    # Store timezone-naive values consistently in MySQL.
    if parsed.tzinfo is not None:
        parsed = parsed.replace(tzinfo=None)

    return parsed


def safe_number(value):

    if value is None or value == "":
        return None

    try:
        number = float(value)

        if not math.isfinite(number):
            return None

        return number

    except (ValueError, TypeError, OverflowError):
        return None


def get_limit(value, default=DEFAULT_LIMIT):

    try:
        limit = int(value)
    except (ValueError, TypeError):
        raise ValueError("limit must be a number")

    if limit < 1 or limit > MAX_LIMIT:
        raise ValueError(
            f"limit must be between 1 and {MAX_LIMIT}"
        )

    return limit


# =========================================================
# FETCH DATA FROM XKDR
# =========================================================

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
        raise ValueError(
            "XKDR_API_KEY is not configured"
        )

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
        timeout=(10, 45)
    )

    response.raise_for_status()

    result = response.json()

    if not isinstance(result, dict):
        raise ValueError(
            "Invalid response from XKDR"
        )

    if not isinstance(result.get("data"), list):
        raise ValueError(
            "XKDR response does not contain a valid data list"
        )

    return result


# =========================================================
# SAVE HISTORICAL RECORDS INTO MYSQL
# =========================================================

def save_historical_records(city, records):

    connection = None
    cursor = None

    processed = 0
    skipped = 0

    try:

        connection = get_db_connection()
        cursor = connection.cursor()

        # Find city ID.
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

        batch = []

        def save_batch():

            nonlocal processed

            if not batch:
                return

            cursor.executemany(
                insert_query,
                batch
            )

            connection.commit()

            processed += len(batch)
            batch.clear()

        for record in records:

            try:

                if not isinstance(record, dict):
                    skipped += 1
                    continue

                period_start = parse_period_start(
                    record.get("period_start")
                )

                parameter_name = record.get(
                    "parameter_name"
                )

                if parameter_name not in SUPPORTED_POLLUTANTS:
                    skipped += 1
                    continue

                mean_value = safe_number(
                    record.get("mean")
                )

                min_value = safe_number(
                    record.get("min")
                )

                max_value = safe_number(
                    record.get("max")
                )

                sample_count = record.get("n")

                if sample_count is not None:
                    try:
                        sample_count = int(sample_count)
                    except (ValueError, TypeError, OverflowError):
                        sample_count = None

                station_id = str(
                    record.get("station_id") or ""
                )[:150]

                unit = record.get("unit")

                if unit is not None:
                    unit = str(unit)[:50]

                batch.append((
                    city_id,
                    station_id,
                    parameter_name,
                    period_start,
                    mean_value,
                    min_value,
                    max_value,
                    sample_count,
                    unit,
                    SOURCE_NAME
                ))

                # Save each small batch.
                if len(batch) >= BATCH_SIZE:
                    save_batch()

            except (ValueError, TypeError, KeyError):
                skipped += 1

        # Save remaining records.
        save_batch()

        return {
            "city": city,
            "processed_rows": processed,
            "skipped_rows": skipped,
            "batch_size": BATCH_SIZE,
            "status": "success"
        }

    except Exception:

        if connection:
            try:
                connection.rollback()
            except Exception:
                logger.exception("Database rollback failed")

        logger.exception(
            "Historical database import failed for %s",
            city
        )

        raise

    finally:

        if cursor:
            try:
                cursor.close()
            except Exception:
                logger.exception("Cursor close failed")

        if connection:
            try:
                connection.close()
            except Exception:
                logger.exception("Database connection close failed")


# =========================================================
# API 1: GET HISTORICAL DATA FROM XKDR
# GET /api/historical/data
# =========================================================

@historical_bp.route("/data", methods=["GET"])
def get_historical_data():

    city = request.args.get(
        "city", "Chennai"
    ).strip()

    pollutant = request.args.get(
        "parameter", "PM2.5"
    ).strip()

    start_date = request.args.get(
        "start", "2024-01-01"
    ).strip()

    end_date = request.args.get(
        "end", "2024-01-01"
    ).strip()

    aggregation = request.args.get(
        "agg", "hourly"
    ).strip().lower()

    try:
        limit = get_limit(
            request.args.get("limit", DEFAULT_LIMIT)
        )
    except ValueError as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 400

    valid, error = validate_city_pollutant(
        city, pollutant
    )

    if not valid:
        return jsonify({
            "status": "error",
            "message": error
        }), 400

    if aggregation not in SUPPORTED_AGGREGATIONS:
        return jsonify({
            "status": "error",
            "message": "Invalid aggregation"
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
            "start": start_date,
            "end": end_date,
            "aggregation": aggregation,
            "meta": result.get("meta", {}),
            "data": result.get("data", [])
        }), 200

    except requests.exceptions.Timeout:

        return jsonify({
            "status": "error",
            "message": "Historical API request timed out"
        }), 504

    except requests.exceptions.RequestException:

        logger.exception("XKDR API request failed")

        return jsonify({
            "status": "error",
            "message": "Historical provider connection failed"
        }), 502

    except ValueError as error:

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500

    except Exception:

        logger.exception(
            "Unexpected historical data error"
        )

        return jsonify({
            "status": "error",
            "message": "Failed to fetch historical data"
        }), 500


# =========================================================
# API 2: IMPORT HISTORICAL DATA INTO MYSQL
# POST /api/historical/import
# =========================================================

@historical_bp.route("/import", methods=["POST"])
def import_historical_data():

    body = request.get_json(silent=True) or {}

    city = body.get("city")

    cities = [city] if city else SUPPORTED_CITIES

    pollutant = body.get(
        "parameter", "PM2.5"
    )

    start_date = body.get(
        "start", "2024-01-01"
    )

    end_date = body.get(
        "end", "2024-01-01"
    )

    aggregation = str(
        body.get("agg", "hourly")
    ).lower()

    try:
        limit = get_limit(
            body.get("limit", DEFAULT_LIMIT)
        )
    except ValueError as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 400

    if not isinstance(cities, list) or any(
        item not in SUPPORTED_CITIES for item in cities
    ):
        return jsonify({
            "status": "error",
            "message": "Unsupported city",
            "supported_cities": SUPPORTED_CITIES
        }), 400

    if pollutant not in SUPPORTED_POLLUTANTS:
        return jsonify({
            "status": "error",
            "message": "Unsupported pollutant",
            "supported_pollutants": SUPPORTED_POLLUTANTS
        }), 400

    if aggregation not in SUPPORTED_AGGREGATIONS:
        return jsonify({
            "status": "error",
            "message": "Invalid aggregation",
            "supported_aggregations": SUPPORTED_AGGREGATIONS
        }), 400

    if not validate_dates(start_date, end_date):
        return jsonify({
            "status": "error",
            "message": "Invalid date range. Use YYYY-MM-DD."
        }), 400

    results = []

    for selected_city in cities:

        try:

            logger.info(
                "Starting historical import: city=%s, parameter=%s, start=%s, end=%s",
                selected_city,
                pollutant,
                start_date,
                end_date
            )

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

            meta = api_result.get("meta", {})

            if not isinstance(meta, dict):
                meta = {}

            results.append({
                **save_result,
                "source": SOURCE_NAME,
                "truncated": meta.get("truncated", False)
            })

        except requests.exceptions.Timeout:

            logger.exception(
                "XKDR timeout for %s",
                selected_city
            )

            results.append({
                "city": selected_city,
                "status": "error",
                "message": "XKDR request timed out"
            })

        except requests.exceptions.RequestException:

            logger.exception(
                "XKDR request failed for %s",
                selected_city
            )

            results.append({
                "city": selected_city,
                "status": "error",
                "message": "XKDR provider request failed"
            })

        except Exception:

            logger.exception(
                "Historical import failed for %s",
                selected_city
            )

            results.append({
                "city": selected_city,
                "status": "error",
                "message": "Historical import failed. Check Render logs."
            })

    successful_cities = sum(
        1 for item in results
        if item.get("status") == "success"
    )

    total_rows = sum(
        item.get("processed_rows", 0)
        for item in results
    )

    overall_status = (
        "success"
        if successful_cities == len(cities)
        else "partial"
        if successful_cities > 0
        else "error"
    )

    return jsonify({
        "status": overall_status,
        "message": "Historical import completed",
        "parameter": pollutant,
        "start": start_date,
        "end": end_date,
        "aggregation": aggregation,
        "successful_cities": successful_cities,
        "total_cities": len(cities),
        "total_processed_rows": total_rows,
        "results": results
    }), 200 if successful_cities > 0 else 500


# =========================================================
# API 3: GET STORED HISTORICAL DATA FROM MYSQL
# GET /api/historical/stored
# =========================================================

@historical_bp.route("/stored", methods=["GET"])
def get_stored_historical_data():

    city = request.args.get(
        "city", "Chennai"
    ).strip()

    pollutant = request.args.get(
        "parameter", "PM2.5"
    ).strip()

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
        limit = get_limit(
            request.args.get("limit", 5000),
            default=5000
        )
    except ValueError as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 400

    valid, error = validate_city_pollutant(
        city, pollutant
    )

    if not valid:
        return jsonify({
            "status": "error",
            "message": error
        }), 400

    if not validate_dates(start_date, end_date):
        return jsonify({
            "status": "error",
            "message": "Invalid date range. Use YYYY-MM-DD."
        }), 400

    connection = None
    cursor = None

    try:

        connection = get_db_connection()
        cursor = connection.cursor()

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
            JOIN cities c
                ON c.id = h.city_id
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
            ORDER BY
                h.period_start ASC,
                h.station_id ASC
            LIMIT %s
        """

        params.append(limit)

        cursor.execute(sql, params)

        rows = cursor.fetchall()

        # Get available stations for this city and pollutant.
        station_sql = """
            SELECT DISTINCT h.station_id
            FROM historical_air_quality h
            JOIN cities c
                ON c.id = h.city_id
            WHERE c.city_name = %s
              AND h.parameter_name = %s
            ORDER BY h.station_id
        """

        cursor.execute(
            station_sql,
            (city, pollutant)
        )

        station_rows = cursor.fetchall()

        stations = [
            row["station_id"]
            for row in station_rows
        ]

        data = []

        for row in rows:

            item = dict(row)

            if item.get("period_start"):
                item["period_start"] = (
                    item["period_start"].isoformat()
                )

            data.append(item)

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

    except Exception:

        logger.exception(
            "Failed to retrieve stored historical data"
        )

        return jsonify({
            "status": "error",
            "message": "Failed to retrieve stored historical data"
        }), 500

    finally:

        if cursor:
            try:
                cursor.close()
            except Exception:
                logger.exception("Cursor close failed")

        if connection:
            try:
                connection.close()
            except Exception:
                logger.exception("Connection close failed")
