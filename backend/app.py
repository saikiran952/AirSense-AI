import os
from flask import Flask, jsonify
from flask_cors import CORS

from config import Config

from routes.health import health_bp
from routes.cities import cities_bp
from routes.dashboard import dashboard_bp
from routes.historical import historical_bp
from routes.predictions import predictions_bp
from routes.live import live_bp


def create_app():
    app = Flask(__name__)

    # Load configuration
    app.config.from_object(Config)

           # Enable CORS for local development and deployed frontend
    allowed_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    frontend_url = os.getenv("FRONTEND_URL")

    if frontend_url:
        allowed_origins.append(frontend_url.rstrip("/"))

    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": allowed_origins
            }
        }
    )

    # Register API blueprints
    app.register_blueprint(health_bp)
    app.register_blueprint(cities_bp)
    app.register_blueprint(dashboard_bp)
    app.register_blueprint(historical_bp)
    app.register_blueprint(predictions_bp)
    app.register_blueprint(live_bp)

    # Home route
    @app.route("/")
    def home():
        return jsonify({
            "project": "AirSense AI",
            "message": "Air Quality Monitoring API is running",
            "status": "success",
            "version": "3.0"
        })

    # API 404 handler
    @app.errorhandler(404)
    def not_found(error):
        return jsonify({
            "status": "error",
            "message": "API endpoint not found"
        }), 404

    # Internal server error handler
    @app.errorhandler(500)
    def internal_error(error):
        return jsonify({
            "status": "error",
            "message": "Internal server error"
        }), 500

    return app


app = create_app()


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )
