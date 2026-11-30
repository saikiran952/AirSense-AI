
from flask import Blueprint, jsonify
from database.db import get_db_connection

cities_bp = Blueprint("cities", __name__)


@cities_bp.route("/api/cities", methods=["GET"])
def get_cities():

    connection = None

    try:
        connection = get_db_connection()

        with connection.cursor() as cursor:

            cursor.execute("""
                SELECT
                    id,
                    city_name,
                    state,
                    country,
                    latitude,
                    longitude
                FROM cities
                ORDER BY city_name
            """)

            cities = cursor.fetchall()

        return jsonify({
            "status": "success",
            "count": len(cities),
            "data": cities
        })

    except Exception as error:

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500

    finally:
        if connection:
            connection.close()
