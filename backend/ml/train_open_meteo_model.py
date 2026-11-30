
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.ensemble import (
    ExtraTreesRegressor,
    RandomForestRegressor,
    HistGradientBoostingRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


BASE_DIR = Path(__file__).resolve().parent

DATA_FILE = BASE_DIR / "datasets" / "open_meteo_four_cities_daily.csv"

ARTIFACT_DIR = BASE_DIR / "artifacts"
MODEL_FILE = ARTIFACT_DIR / "open_meteo_best_model.pkl"
RESULT_FILE = ARTIFACT_DIR / "open_meteo_training_results.json"


FEATURE_COLUMNS = [
    "City",
    "current_aqi",
    "month",
    "day_of_week",
    "day_of_year",
    "PM2.5",
    "PM10",
    "CO",
    "NO2",
    "SO2",
    "O3",
]

NUMERIC_FEATURES = [
    column for column in FEATURE_COLUMNS
    if column != "City"
]

CATEGORICAL_FEATURES = ["City"]


def load_and_prepare_data():
    print("\nLoading Open-Meteo dataset...")

    if not DATA_FILE.exists():
        raise FileNotFoundError(
            f"Dataset not found: {DATA_FILE}"
        )

    df = pd.read_csv(DATA_FILE)

    required_columns = [
        "City",
        "Date",
        "AQI",
        "PM2.5",
        "PM10",
        "CO",
        "NO2",
        "SO2",
        "O3",
    ]

    missing = [
        column for column in required_columns
        if column not in df.columns
    ]

    if missing:
        raise ValueError(
            f"Missing dataset columns: {missing}"
        )

    df["Date"] = pd.to_datetime(
        df["Date"],
        errors="coerce",
    )

    numeric_columns = [
        "AQI", "PM2.5", "PM10",
        "CO", "NO2", "SO2", "O3",
    ]

    for column in numeric_columns:
        df[column] = pd.to_numeric(
            df[column],
            errors="coerce",
        )

    df = df.dropna(
        subset=["City", "Date", "AQI"]
    )

    df = df.sort_values(
        ["City", "Date"]
    ).reset_index(drop=True)

    # Current day's AQI becomes an input feature.
    df["current_aqi"] = df["AQI"]

    df["month"] = df["Date"].dt.month
    df["day_of_week"] = df["Date"].dt.dayofweek
    df["day_of_year"] = df["Date"].dt.dayofyear

    # Predict the following calendar day's AQI.
    df["target_date"] = (
        df.groupby("City")["Date"].shift(-1)
    )

    df["next_day_AQI"] = (
        df.groupby("City")["AQI"].shift(-1)
    )

    # Prevent learning across missing calendar dates.
    consecutive_days = (
        df["target_date"] - df["Date"]
    ).dt.days == 1

    df = df[consecutive_days].copy()

    df = df.dropna(
        subset=["next_day_AQI"]
    )

    if len(df) < 100:
        raise ValueError(
            "Not enough valid training records."
        )

    print("Prepared training samples:", len(df))
    print("\nSamples per city:")
    print(df.groupby("City").size())

    print("\nDate range:")
    print(df["Date"].min().date(), "to", df["Date"].max().date())

    return df


def build_preprocessor():
    numeric_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )

    categorical_pipeline = Pipeline(
        steps=[
            (
                "imputer",
                SimpleImputer(strategy="most_frequent"),
            ),
            (
                "encoder",
                OneHotEncoder(handle_unknown="ignore"),
            ),
        ]
    )

    return ColumnTransformer(
        transformers=[
            (
                "numeric",
                numeric_pipeline,
                NUMERIC_FEATURES,
            ),
            (
                "categorical",
                categorical_pipeline,
                CATEGORICAL_FEATURES,
            ),
        ]
    )


def main():
    print("======================================")
    print("AIRSENSE AI - OPEN-METEO MODEL TRAINING")
    print("======================================")

    df = load_and_prepare_data()

    # Chronological split: never randomly mix future dates
    # into the training data.
    unique_dates = np.array(
        sorted(df["Date"].unique())
    )

    split_index = int(len(unique_dates) * 0.80)

    split_date = pd.Timestamp(
        unique_dates[split_index]
    )

    train_df = df[df["Date"] < split_date].copy()
    test_df = df[df["Date"] >= split_date].copy()

    X_train = train_df[FEATURE_COLUMNS]
    y_train = train_df["next_day_AQI"]

    X_test = test_df[FEATURE_COLUMNS]
    y_test = test_df["next_day_AQI"]

    print("\nTraining records:", len(X_train))
    print("Testing records:", len(X_test))
    print("Test period starts:", split_date.date())

    models = {
        "Random Forest": RandomForestRegressor(
            n_estimators=300,
            max_depth=18,
            min_samples_split=4,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1,
        ),

        "Extra Trees": ExtraTreesRegressor(
            n_estimators=300,
            max_depth=18,
            min_samples_split=4,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1,
        ),

        "Hist Gradient Boosting": HistGradientBoostingRegressor(
            max_iter=200,
            learning_rate=0.06,
            max_leaf_nodes=20,
            l2_regularization=1.0,
            random_state=42,
        ),
    }

    results = []
    best_mae = float("inf")
    best_model = None
    best_name = None

    for model_name, regressor in models.items():
        print(f"\nTraining {model_name}...")

        pipeline = Pipeline(
            steps=[
                ("preprocessor", build_preprocessor()),
                ("regressor", regressor),
            ]
        )

        pipeline.fit(X_train, y_train)

        predictions = pipeline.predict(X_test)

        mae = mean_absolute_error(
            y_test,
            predictions,
        )

        rmse = np.sqrt(
            mean_squared_error(y_test, predictions)
        )

        r2 = r2_score(
            y_test,
            predictions,
        )

        print(f"MAE:  {mae:.3f}")
        print(f"RMSE: {rmse:.3f}")
        print(f"R2:   {r2:.4f}")

        results.append({
            "model": model_name,
            "mae": round(float(mae), 4),
            "rmse": round(float(rmse), 4),
            "r2": round(float(r2), 4),
        })

        if mae < best_mae:
            best_mae = mae
            best_model = pipeline
            best_name = model_name

    # Refit selected model on all available valid records
    # after evaluating it on the chronological holdout.
    print(f"\nBest model: {best_name}")
    print("Refitting selected model on all records...")

    best_model.fit(
        df[FEATURE_COLUMNS],
        df["next_day_AQI"],
    )

    ARTIFACT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    model_package = {
        "model": best_model,
        "model_name": best_name,
        "feature_columns": FEATURE_COLUMNS,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "target": "next_day_AQI",
        "aqi_scale": "US AQI",
        "data_source": "Open-Meteo Air Quality API",
        "prediction_horizon": "Next calendar day",
        "metrics": next(
            item for item in results
            if item["model"] == best_name
        ),
    }

    joblib.dump(
        model_package,
        MODEL_FILE,
    )

    result_package = {
        "best_model": best_name,
        "aqi_scale": "US AQI",
        "data_source": "Open-Meteo",
        "training_records": len(train_df),
        "testing_records": len(test_df),
        "total_samples": len(df),
        "test_start_date": str(split_date.date()),
        "results": results,
    }

    with open(
        RESULT_FILE,
        "w",
        encoding="utf-8",
    ) as file:
        json.dump(
            result_package,
            file,
            indent=4,
        )

    print("\n======================================")
    print("MODEL TRAINING COMPLETED")
    print("======================================")
    print("Best model:", best_name)
    print("Model saved:", MODEL_FILE)
    print("Results saved:", RESULT_FILE)
    print("\nModel comparison:")

    for result in results:
        print(
            f"{result['model']}: "
            f"MAE={result['mae']}, "
            f"RMSE={result['rmse']}, "
            f"R2={result['r2']}"
        )


if __name__ == "__main__":
    main()
