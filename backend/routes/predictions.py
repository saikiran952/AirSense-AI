
from pathlib import Path
from datetime import timedelta

import joblib
import pandas as pd

from flask import Blueprint, jsonify, request
from database.db import get_db_connection


predictions_bp = Blueprint("predictions", __name__)

BASE_DIR = Path(__file__).resolve().parent.parent

MODEL_PATH = (
    BASE_DIR / "ml" / "artifacts" / "open_meteo_best_model.pkl"
)

_model_package = None


def load_model():
    global _model_package

    if _model_package is None:
        if not MODEL_PATH.exists():
            raise FileNotFoundError(
                f"Trained model not found: {MODEL_PATH}"
            )

        _model_package = joblib.load(MODEL_PATH)

    return _model_package


def get_aqi_category(aqi):
    if aqi <= 50:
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


@predictions_bp.route("/api/predictions", methods=["GET"])
def get_predictions():

    city = request.args.get("city", "Chennai").strip()

    try:
        limit = int(request.args.get("limit", 30))

        if limit < 1 or limit > 365:
            raise ValueError()

    except ValueError:
        return jsonify({
            "status": "error",
            "message": "Limit must be between 1 and 365"
        }), 400

    connection = None

    try:
        # Load trained model
        package = load_model()

        model = package["model"]
        model_name = package["model_name"]
        feature_columns = package["feature_columns"]

        connection = get_db_connection()

        with connection.cursor() as cursor:

            # Find city
            cursor.execute(
                """
                SELECT id, city_name
                FROM cities
                WHERE city_name = %s
                """,
                (city,)
            )

            city_data = cursor.fetchone()

            if not city_data:
                return jsonify({
                    "status": "error",
                    "message": "City not found"
                }), 404

            city_id = city_data["id"]

            # Get latest Open-Meteo reading
            cursor.execute(
                """
                SELECT
                    recorded_at,
                    aqi,
                    pm25,
                    pm10,
                    co,
                    no2,
                    so2,
                    o3
                FROM air_quality_readings
                WHERE city_id = %s
                  AND source = 'OPEN_METEO'
                  AND aqi IS NOT NULL
                ORDER BY recorded_at DESC
                LIMIT 1
                """,
                (city_id,)
            )

            live_data = cursor.fetchone()

            if not live_data:
                return jsonify({
                    "status": "error",
                    "message": (
                        f"No Open-Meteo live reading found for {city}. "
                        "Refresh live monitoring first."
                    )
                }), 404

            recorded_at = live_data["recorded_at"]

            if isinstance(recorded_at, str):
                recorded_at = pd.to_datetime(recorded_at)

            current_date = pd.Timestamp(recorded_at).date()
            prediction_date = current_date + timedelta(days=1)

            # Prepare model input
            input_data = {
                "City": city,
                "current_aqi": float(live_data["aqi"]),
                "month": current_date.month,
                "day_of_week": current_date.weekday(),
                "day_of_year": current_date.timetuple().tm_yday,
                "PM2.5": live_data["pm25"],
                "PM10": live_data["pm10"],
                "CO": live_data["co"],
                "NO2": live_data["no2"],
                "SO2": live_data["so2"],
                "O3": live_data["o3"],
            }

            input_frame = pd.DataFrame(
                [input_data],
                columns=feature_columns
            )

            # Generate next-day prediction
            predicted_aqi = float(
                model.predict(input_frame)[0]
            )

            predicted_aqi = max(0, predicted_aqi)

            predicted_aqi = round(predicted_aqi, 2)

            predicted_category = get_aqi_category(
                predicted_aqi
            )

            # Always INSERT a new prediction record.
            # Previous prediction records are preserved.
            cursor.execute(
                """
                INSERT INTO predictions (
                    city_id,
                    prediction_date,
                    predicted_aqi,
                    predicted_category,
                    model_name
                )
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    city_id,
                    prediction_date,
                    predicted_aqi,
                    predicted_category,
                    model_name
                )
            )

            prediction_id = cursor.lastrowid

            connection.commit()

            # Fetch prediction history
            cursor.execute(
                """
                SELECT
                    id,
                    prediction_date,
                    predicted_aqi,
                    predicted_category,
                    model_name,
                    created_at
                FROM predictions
                WHERE city_id = %s
                ORDER BY created_at DESC, id DESC
                LIMIT %s
                """,
                (city_id, limit)
            )

            records = cursor.fetchall()

        # Convert database values to JSON-compatible values
        for record in records:

            for field in ["prediction_date", "created_at"]:
                if record[field]:
                    record[field] = record[field].isoformat()

            if record["predicted_aqi"] is not None:
                record["predicted_aqi"] = float(
                    record["predicted_aqi"]
                )

        return jsonify({
            "status": "success",
            "city": city,
            "aqi_scale": "US AQI",
            "prediction_horizon": "Next day",
            "model_name": model_name,
            "current_aqi": float(live_data["aqi"]),
            "current_reading_date": str(current_date),
            "prediction_date": str(prediction_date),
            "predicted_aqi": predicted_aqi,
            "predicted_category": predicted_category,
            "prediction_id": prediction_id,
            "count": len(records),
            "data": records
        }), 200

    except FileNotFoundError as error:
        if connection:
            connection.rollback()

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500

    except Exception as error:
        if connection:
            connection.rollback()

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500

    finally:
        if connection:
            connection.close()
