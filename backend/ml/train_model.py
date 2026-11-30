
import argparse
import json
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor, ExtraTreesRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

warnings.filterwarnings("ignore")

# --------------------------------------------------
# PROJECT PATHS
# --------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BASE_DIR.parent
PROJECT_DIR = BACKEND_DIR.parent

MODEL_DIR = BASE_DIR / "artifacts"
MODEL_PATH = MODEL_DIR / "best_model.pkl"
RESULTS_PATH = MODEL_DIR / "training_results.json"

CANDIDATE_DATASETS = [
    BASE_DIR / "datasets" / "four_cities_cleaned.csv",
    BASE_DIR / "datasets" / "processed" / "four_cities_cleaned.csv",
    BACKEND_DIR / "datasets" / "four_cities_cleaned.csv",
    PROJECT_DIR / "ml" / "datasets" / "processed" / "four_cities_cleaned.csv",
    PROJECT_DIR / "four_cities_cleaned.csv",
]

# Pollutant columns expected in your dataset.
POLLUTANT_COLUMNS = [
    "PM2.5",
    "PM10",
    "NO",
    "NO2",
    "NOx",
    "NH3",
    "CO",
    "SO2",
    "O3",
    "Benzene",
    "Toluene",
    "Xylene",
]

# --------------------------------------------------
# FIND DATASET
# --------------------------------------------------

def find_dataset(custom_path=None):
    if custom_path:
        path = Path(custom_path).expanduser().resolve()

        if not path.exists():
            raise FileNotFoundError(
                f"Dataset not found: {path}"
            )

        return path

    for path in CANDIDATE_DATASETS:
        if path.exists():
            return path

    raise FileNotFoundError(
        "\nCould not find four_cities_cleaned.csv.\n"
        "Place it in backend/ml/datasets/ or run:\n"
        "python train_model.py --data \"FULL_PATH_TO_CSV\"\n"
    )

# --------------------------------------------------
# LOAD AND CLEAN DATA
# --------------------------------------------------

def load_dataset(csv_path):
    print("\nLoading dataset...")
    df = pd.read_csv(csv_path)

    # Remove extra spaces from column names.
    df.columns = df.columns.astype(str).str.strip()

    required = ["City", "Date", "AQI"]

    missing = [
        column for column in required
        if column not in df.columns
    ]

    if missing:
        raise ValueError(
            f"Required columns missing from CSV: {missing}"
        )

    df["City"] = df["City"].astype(str).str.strip()
    df["Date"] = pd.to_datetime(
        df["Date"], errors="coerce"
    )

    df["AQI"] = pd.to_numeric(
        df["AQI"], errors="coerce"
    )

    df = df.dropna(
        subset=["City", "Date", "AQI"]
    )

    # Keep only valid non-negative AQI values.
    df = df[df["AQI"] >= 0].copy()

    # Convert pollutant columns to numeric values.
    available_pollutants = []

    for column in POLLUTANT_COLUMNS:
        if column in df.columns:
            df[column] = pd.to_numeric(
                df[column], errors="coerce"
            )
            available_pollutants.append(column)

    if not available_pollutants:
        raise ValueError(
            "No pollutant columns were found in the dataset."
        )

    # One row per city per date.
    # Duplicate daily records are averaged.
    aggregation = {
        "AQI": "mean"
    }

    for column in available_pollutants:
        aggregation[column] = "mean"

    df = (
        df.groupby(["City", "Date"], as_index=False)
        .agg(aggregation)
    )

    df = df.sort_values(
        ["City", "Date"]
    ).reset_index(drop=True)

    print(f"Cleaned records: {len(df)}")
    print(f"Cities: {sorted(df['City'].unique().tolist())}")
    print(f"Pollutants: {available_pollutants}")

    return df, available_pollutants

# --------------------------------------------------
# CREATE NEXT-DAY TRAINING DATA
# --------------------------------------------------

def create_training_data(df, pollutants):
    print("\nPreparing next-day AQI training data...")

    parts = []

    for city, group in df.groupby("City"):
        group = group.sort_values("Date").copy()

        # Target is the next calendar day's AQI.
        group["target_aqi"] = group["AQI"].shift(-1)
        group["target_date"] = group["Date"].shift(-1)

        # Do not treat a later available date as tomorrow.
        next_day = (
            group["target_date"] - group["Date"]
        ).dt.days == 1

        group = group[next_day].copy()

        if group.empty:
            continue

        # Features available on the current day.
        group["month"] = group["Date"].dt.month
        group["day_of_week"] = group["Date"].dt.dayofweek
        group["day_of_year"] = group["Date"].dt.dayofyear

        group["current_aqi"] = group["AQI"]

        parts.append(group)

    if not parts:
        raise ValueError(
            "No consecutive daily records found. "
            "The dataset must contain consecutive dates "
            "for next-day AQI training."
        )

    data = pd.concat(parts, ignore_index=True)

    feature_columns = [
        "City",
        "current_aqi",
        "month",
        "day_of_week",
        "day_of_year",
    ] + pollutants

    X = data[feature_columns].copy()
    y = data["target_aqi"].astype(float).copy()

    # Remove invalid targets.
    valid = y.notna() & np.isfinite(y)

    X = X.loc[valid].reset_index(drop=True)
    y = y.loc[valid].reset_index(drop=True)

    dates = (
        data.loc[valid, "target_date"]
        .reset_index(drop=True)
    )

    print(f"Training samples: {len(X)}")

    return X, y, dates, feature_columns

# --------------------------------------------------
# BUILD MODEL PIPELINE
# --------------------------------------------------

def build_pipeline(model):
    categorical_features = ["City"]

    numeric_features = [
        column for column in [
            "current_aqi",
            "month",
            "day_of_week",
            "day_of_year",
        ] + POLLUTANT_COLUMNS
    ]

    numeric_features = [
        column for column in numeric_features
        if column != "City"
    ]

    numeric_pipeline = Pipeline([
        (
            "imputer",
            SimpleImputer(strategy="median")
        ),
        (
            "scaler",
            StandardScaler()
        ),
    ])

    try:
        encoder = OneHotEncoder(
            handle_unknown="ignore",
            sparse_output=True
        )
    except TypeError:
        # Compatibility with older scikit-learn.
        encoder = OneHotEncoder(
            handle_unknown="ignore",
            sparse=True
        )

    categorical_pipeline = Pipeline([
        (
            "imputer",
            SimpleImputer(strategy="most_frequent")
        ),
        (
            "encoder",
            encoder
        ),
    ])

    preprocessor = ColumnTransformer([
        (
            "numeric",
            numeric_pipeline,
            numeric_features
        ),
        (
            "categorical",
            categorical_pipeline,
            categorical_features
        ),
    ])

    return Pipeline([
        ("preprocessor", preprocessor),
        ("model", model),
    ])

# --------------------------------------------------
# EVALUATION
# --------------------------------------------------

def evaluate_model(model, X_train, y_train, X_test, y_test):
    model.fit(X_train, y_train)

    predictions = model.predict(X_test)

    mae = mean_absolute_error(
        y_test, predictions
    )

    rmse = np.sqrt(
        mean_squared_error(y_test, predictions)
    )

    r2 = (
        r2_score(y_test, predictions)
        if len(y_test) > 1
        else float("nan")
    )

    return {
        "pipeline": model,
        "mae": float(mae),
        "rmse": float(rmse),
        "r2": float(r2),
    }

# --------------------------------------------------
# TRAIN AND COMPARE MODELS
# --------------------------------------------------

def train_models(X, y, dates, feature_columns):
    print("\nSplitting data chronologically...")

    # Never randomly shuffle time-series data.
    split_date = dates.quantile(0.80)

    train_mask = dates < split_date
    test_mask = dates >= split_date

    X_train = X.loc[train_mask].copy()
    X_test = X.loc[test_mask].copy()

    y_train = y.loc[train_mask].copy()
    y_test = y.loc[test_mask].copy()

    if len(X_train) < 10 or len(X_test) < 2:
        raise ValueError(
            "Not enough training/testing samples. "
            "Check the available consecutive daily records."
        )

    print(f"Training rows: {len(X_train)}")
    print(f"Testing rows: {len(X_test)}")
    print(f"Test period starts: {split_date}")

    models = {
        "Random Forest": RandomForestRegressor(
            n_estimators=300,
            max_depth=18,
            min_samples_split=4,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1
        ),

        "Extra Trees": ExtraTreesRegressor(
            n_estimators=300,
            max_depth=18,
            min_samples_split=4,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1
        ),
    }

    # Add XGBoost when installed.
    try:
        from xgboost import XGBRegressor

        models["XGBoost"] = XGBRegressor(
            n_estimators=300,
            max_depth=5,
            learning_rate=0.04,
            subsample=0.85,
            colsample_bytree=0.85,
            objective="reg:squarederror",
            random_state=42,
            n_jobs=-1
        )

    except ImportError:
        print(
            "\nXGBoost is not installed. "
            "Random Forest and Extra Trees will be compared."
        )

    results = {}

    for name, estimator in models.items():
        print(f"\nTraining {name}...")

        pipeline = build_pipeline(estimator)

        result = evaluate_model(
            pipeline,
            X_train,
            y_train,
            X_test,
            y_test
        )

        results[name] = result

        print(f"{name} results:")
        print(f"MAE:  {result['mae']:.3f}")
        print(f"RMSE: {result['rmse']:.3f}")
        print(f"R2:   {result['r2']:.4f}")

    # Select the model with the lowest test MAE.
    best_name = min(
        results,
        key=lambda name: results[name]["mae"]
    )

    best_result = results[best_name]

    print("\n--------------------------------")
    print("BEST MODEL:", best_name)
    print("--------------------------------")
    print(f"MAE:  {best_result['mae']:.3f}")
    print(f"RMSE: {best_result['rmse']:.3f}")
    print(f"R2:   {best_result['r2']:.4f}")

    # Refit selected model on all available training samples.
    # The test metrics above remain the holdout evaluation.
    best_model = best_result["pipeline"]
    best_model.fit(X, y)

    return (
        best_name,
        best_model,
        best_result,
        results,
        feature_columns
    )

# --------------------------------------------------
# SAVE MODEL AND RESULTS
# --------------------------------------------------

def save_artifacts(
    best_name,
    best_model,
    best_result,
    all_results,
    feature_columns,
    pollutants,
):
    MODEL_DIR.mkdir(
        parents=True,
        exist_ok=True
    )

    artifact = {
        "model": best_model,
        "model_name": best_name,
        "feature_columns": feature_columns,
        "pollutant_columns": pollutants,
        "target": "next_day_AQI",
        "aqi_scale": "Dataset AQI scale",
        "metrics": {
            "mae": best_result["mae"],
            "rmse": best_result["rmse"],
            "r2": best_result["r2"],
        },
    }

    joblib.dump(
        artifact,
        MODEL_PATH
    )

    summary = {}

    for name, result in all_results.items():
        summary[name] = {
            "mae": result["mae"],
            "rmse": result["rmse"],
            "r2": result["r2"],
        }

    with open(
        RESULTS_PATH,
        "w",
        encoding="utf-8"
    ) as file:
        json.dump(
            {
                "best_model": best_name,
                "results": summary,
            },
            file,
            indent=4
        )

    print("\nModel saved successfully!")
    print(f"Model: {MODEL_PATH}")
    print(f"Results: {RESULTS_PATH}")

# --------------------------------------------------
# MAIN
# --------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="Train AirSense AI next-day AQI model"
    )

    parser.add_argument(
        "--data",
        type=str,
        default=None,
        help="Full path to four_cities_cleaned.csv"
    )

    args = parser.parse_args()

    try:
        csv_path = find_dataset(args.data)

        print("--------------------------------")
        print("AirSense AI - ML MODEL TRAINING")
        print("--------------------------------")
        print(f"Dataset: {csv_path}")

        df, pollutants = load_dataset(csv_path)

        X, y, dates, feature_columns = create_training_data(
            df,
            pollutants
        )

        (
            best_name,
            best_model,
            best_result,
            results,
            feature_columns,
        ) = train_models(
            X,
            y,
            dates,
            feature_columns
        )

        save_artifacts(
            best_name,
            best_model,
            best_result,
            results,
            feature_columns,
            pollutants,
        )

        print("\nTraining completed successfully.")
        print("You can now use best_model.pkl in Flask.")

    except Exception as error:
        print("\nTRAINING FAILED")
        print(str(error))
        raise

if __name__ == "__main__":
    main()