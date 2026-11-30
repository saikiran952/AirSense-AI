
from flask import Blueprint, jsonify, request
from database.db import get_db_connection

dashboard_bp = Blueprint("dashboard", __name__)


@dashboard_bp.route("/api/dashboard", methods=["GET"])
def get_dashboard():

    city = request.args.get("city", "Chennai").strip()

    if not city:
        return jsonify({
            "status": "error",
            "message": "City name is required"
        }), 400

    connection = None

    try:
        connection = get_db_connection()

        if connection is None:
            return jsonify({
                "status": "error",
                "message": "Database connection failed"
            }), 500

        with connection.cursor() as cursor:

            # Get city information
            cursor.execute("""
                SELECT id, city_name, state
                FROM cities
                WHERE LOWER(city_name) = LOWER(%s)
                LIMIT 1
            """, (city,))

            city_data = cursor.fetchone()

            if not city_data:
                return jsonify({
                    "status": "error",
                    "message": f"City '{city}' not found"
                }), 404

            # Fetch only Open-Meteo live readings
            cursor.execute("""
                SELECT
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
                    recorded_at,
                    source
                FROM air_quality_readings
                WHERE city_id = %s
                  AND source = 'OPEN_METEO'
                ORDER BY recorded_at DESC
                LIMIT 1
            """, (city_data["id"],))

            reading = cursor.fetchone()

        if reading and reading.get("recorded_at"):
            reading["recorded_at"] = reading[
                "recorded_at"
            ].isoformat()

        return jsonify({
            "status": "success",
            "city": {
                "id": city_data["id"],
                "city_name": city_data["city_name"],
                "state": city_data["state"]
            },
            "has_data": reading is not None,
            "source": "OPEN_METEO" if reading else None,
            "aqi_scale": "US AQI",
            "data": reading
        }), 200

    except Exception as error:

        print("Dashboard API Error:", str(error))

        return jsonify({
            "status": "error",
            "message": "Unable to retrieve Open-Meteo dashboard data",
            "details": str(error)
        }), 500

    finally:
        if connection:
            connection.close()
