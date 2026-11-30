
import { useEffect, useMemo, useState, useCallback } from "react";
import {
  Activity,
  AlertCircle,
  CalendarDays,
  RefreshCw,
  TrendingUp,
  Wind,
  BrainCircuit,
  Gauge,
} from "lucide-react";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { getPredictions } from "../services/api";

const getAQICategory = (aqi) => {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for Sensitive Groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very Unhealthy";
  return "Hazardous";
};

const getAQIColor = (aqi) => {
  if (aqi <= 50) return "#16a34a";
  if (aqi <= 100) return "#ca8a04";
  if (aqi <= 150) return "#ea580c";
  if (aqi <= 200) return "#dc2626";
  if (aqi <= 300) return "#9333ea";
  return "#7f1d1d";
};

const parseDate = (value) => {
  if (!value) return null;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (value) => {
  const date = parseDate(value);

  if (!date) return "Date unavailable";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatDateTime = (value) => {
  const date = parseDate(value);

  if (!date) return "Not available";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const formatRunTime = (value) => {
  const date = parseDate(value);

  if (!date) return "Unknown time";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

export default function AQIPrediction({ city = "Chennai" }) {
  const [predictions, setPredictions] = useState([]);
  const [predictionInfo, setPredictionInfo] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadPredictions = useCallback(
    async (showRefresh = false) => {
      try {
        if (showRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        setError("");

        const response = await getPredictions(city);

        if (response.data?.status !== "success") {
          throw new Error(
            response.data?.message || "Unable to load AQI predictions."
          );
        }

        const result = response.data;

        setPredictions(
          Array.isArray(result.data) ? result.data : []
        );

        setPredictionInfo({
          currentAQI: result.current_aqi,
          predictedAQI: result.predicted_aqi,
          predictedCategory: result.predicted_category,
          predictionDate: result.prediction_date,
          currentReadingDate: result.current_reading_date,
          modelName: result.model_name,
          aqiScale: result.aqi_scale,
          horizon: result.prediction_horizon,
        });
      } catch (err) {
        setError(
          err.response?.data?.message ||
            err.message ||
            "Unable to connect to the prediction service."
        );

        setPredictions([]);
        setPredictionInfo(null);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [city]
  );

  useEffect(() => {
    loadPredictions();
  }, [loadPredictions]);

  // Use created_at instead of prediction_date.
  // This gives every prediction run its own X-axis position.
  const chartData = useMemo(() => {
    return [...predictions]
      .filter(
        (item) =>
          parseDate(item.created_at) &&
          Number.isFinite(Number(item.predicted_aqi))
      )
      .sort(
        (a, b) =>
          new Date(a.created_at) - new Date(b.created_at)
      )
      .map((item, index) => ({
        run: index + 1,
        runLabel: formatRunTime(item.created_at),
        createdAt: item.created_at,
        predictionDate: formatDate(item.prediction_date),
        aqi: Number(item.predicted_aqi),
        category:
          item.predicted_category ||
          getAQICategory(Number(item.predicted_aqi)),
        model: item.model_name,
      }));
  }, [predictions]);

  const latestPrediction = useMemo(() => {
    if (!predictions.length) return null;

    return [...predictions].sort(
      (a, b) =>
        new Date(b.created_at) - new Date(a.created_at)
    )[0];
  }, [predictions]);

  const averageAQI = useMemo(() => {
    if (!predictions.length) return null;

    const total = predictions.reduce(
      (sum, item) => sum + Number(item.predicted_aqi || 0),
      0
    );

    return total / predictions.length;
  }, [predictions]);

  const currentAQI = Number(predictionInfo?.currentAQI);
  const predictedAQI = Number(predictionInfo?.predictedAQI);

  const hasCurrentAQI =
    predictionInfo?.currentAQI !== null &&
    predictionInfo?.currentAQI !== undefined &&
    Number.isFinite(currentAQI);

  const hasPredictedAQI =
    predictionInfo?.predictedAQI !== null &&
    predictionInfo?.predictedAQI !== undefined &&
    Number.isFinite(predictedAQI);

  return (
    <div className="dashboard prediction-page">
      {/* Page heading */}
      <div className="welcome-section">
        <div>
          <p className="eyebrow">AIR QUALITY FORECAST</p>
          <h1>AQI Prediction</h1>
          <p>
            Machine-learning-based next-day air quality prediction for {city}.
          </p>
        </div>

        <button
          className="prediction-refresh"
          onClick={() => loadPredictions(true)}
          disabled={loading || refreshing}
        >
          <RefreshCw
            size={15}
            className={refreshing ? "spin" : ""}
          />
          {refreshing ? "Refreshing..." : "Generate / Refresh"}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="prediction-error">
          <AlertCircle size={19} />
          <span>{error}</span>
          <button onClick={() => loadPredictions(true)}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="prediction-loading">
          <RefreshCw className="spin" size={30} />
          <p>Loading AQI predictions...</p>
        </div>
      ) : (
        <>
          {/* Current and predicted AQI */}
          <div className="prediction-stats">
            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <Gauge size={21} />
              </div>

              <p>Current AQI</p>

              <h2>
                {hasCurrentAQI ? currentAQI.toFixed(0) : "--"}
              </h2>

              <span>
                {hasCurrentAQI
                  ? getAQICategory(currentAQI)
                  : "No live reading"}
              </span>
            </div>

            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <TrendingUp size={21} />
              </div>

              <p>Predicted Next-Day AQI</p>

              <h2
                style={{
                  color: hasPredictedAQI
                    ? getAQIColor(predictedAQI)
                    : undefined,
                }}
              >
                {hasPredictedAQI ? predictedAQI.toFixed(2) : "--"}
              </h2>

              <span>
                {hasPredictedAQI
                  ? predictionInfo.predictedCategory ||
                    getAQICategory(predictedAQI)
                  : "No prediction available"}
              </span>
            </div>

            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <Activity size={21} />
              </div>

              <p>Total Predictions</p>
              <h2>{predictions.length}</h2>
              <span>Saved prediction records</span>
            </div>

            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <BrainCircuit size={21} />
              </div>

              <p>Prediction Model</p>

              <h2 className="model-name">
                {predictionInfo?.modelName || "Not available"}
              </h2>

              <span>Machine learning model</span>
            </div>
          </div>

          {/* Prediction result */}
          {hasPredictedAQI && (
            <div className="panel prediction-feature-panel">
              <div className="panel-heading">
                <div>
                  <h3>ML Prediction Result</h3>
                  <p>
                    {city} · {predictionInfo?.aqiScale || "US AQI"}
                  </p>
                </div>

                <BrainCircuit size={23} color="#15803d" />
              </div>

              <div className="prediction-result-content">
                <div className="prediction-result-value">
                  <span>Predicted AQI</span>

                  <h2 style={{ color: getAQIColor(predictedAQI) }}>
                    {predictedAQI.toFixed(2)}
                  </h2>

                  <span
                    className="prediction-category"
                    style={{
                      color: getAQIColor(predictedAQI),
                      background: `${getAQIColor(predictedAQI)}15`,
                    }}
                  >
                    {predictionInfo.predictedCategory ||
                      getAQICategory(predictedAQI)}
                  </span>
                </div>

                <div className="prediction-result-details">
                  <div>
                    <span>Prediction date</span>
                    <strong>
                      {formatDate(predictionInfo.predictionDate)}
                    </strong>
                  </div>

                  <div>
                    <span>Current reading date</span>
                    <strong>
                      {formatDate(predictionInfo.currentReadingDate)}
                    </strong>
                  </div>

                  <div>
                    <span>Prediction horizon</span>
                    <strong>
                      {predictionInfo.horizon || "Next day"}
                    </strong>
                  </div>

                  <div>
                    <span>ML algorithm</span>
                    <strong>
                      {predictionInfo.modelName || "Not available"}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* History statistics */}
          <div className="prediction-stats prediction-history-stats">
            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <Wind size={21} />
              </div>

              <p>Average Predicted AQI</p>

              <h2>
                {averageAQI !== null
                  ? averageAQI.toFixed(2)
                  : "--"}
              </h2>

              <span>
                {averageAQI !== null
                  ? getAQICategory(averageAQI)
                  : "No prediction data"}
              </span>
            </div>

            <div className="prediction-stat-card">
              <div className="prediction-stat-icon">
                <CalendarDays size={21} />
              </div>

              <p>Latest Prediction Date</p>

              <h2 className="model-name">
                {latestPrediction
                  ? formatDate(latestPrediction.prediction_date)
                  : "--"}
              </h2>

              <span>
                {latestPrediction
                  ? `Last run: ${formatRunTime(latestPrediction.created_at)}`
                  : "No saved prediction history"}
              </span>
            </div>
          </div>

          {/* Prediction trend chart */}
          <div className="panel prediction-chart-panel">
            <div className="panel-heading">
              <div>
                <h3>Predicted AQI Trend</h3>
                <p>
                  Prediction runs over time for {city}
                </p>
              </div>

              <span className="prediction-scale">US AQI</span>
            </div>

            {chartData.length > 0 ? (
              <div className="prediction-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{
                      top: 15,
                      right: 25,
                      left: 5,
                      bottom: 15,
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e8eee8"
                    />

                    <XAxis
                      dataKey="runLabel"
                      interval="preserveStartEnd"
                      minTickGap={25}
                      tick={{
                        fontSize: 11,
                        fill: "#7d8b81",
                      }}
                      axisLine={false}
                      tickLine={false}
                    />

                    <YAxis
                      domain={[0, "auto"]}
                      tick={{
                        fontSize: 11,
                        fill: "#7d8b81",
                      }}
                      axisLine={false}
                      tickLine={false}
                    />

                    <Tooltip
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #e6eee7",
                        fontSize: 12,
                      }}
                      labelFormatter={(label) => `Run time: ${label}`}
                      formatter={(value) => [
                        `${Number(value).toFixed(2)} AQI`,
                        "Predicted AQI",
                      ]}
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;

                        const item = payload[0].payload;

                        return (
                          <div
                            style={{
                              background: "#fff",
                              border: "1px solid #e6eee7",
                              borderRadius: 10,
                              padding: "12px 14px",
                              boxShadow: "0 4px 15px #00000010",
                            }}
                          >
                            <strong>{label}</strong>
                            <p style={{ margin: "7px 0 3px" }}>
                              Predicted AQI:{" "}
                              <strong>{item.aqi.toFixed(2)}</strong>
                            </p>
                            <p style={{ margin: "3px 0" }}>
                              Category: {item.category}
                            </p>
                            <p style={{ margin: "3px 0" }}>
                              Prediction date: {item.predictionDate}
                            </p>
                            <p style={{ margin: "3px 0" }}>
                              Model: {item.model || "Not specified"}
                            </p>
                          </div>
                        );
                      }}
                    />

                    <Line
                      type="monotone"
                      dataKey="aqi"
                      name="Predicted AQI"
                      stroke="#16a34a"
                      strokeWidth={3}
                      dot={{
                        r: 5,
                        fill: "#16a34a",
                        strokeWidth: 2,
                        stroke: "#ffffff",
                      }}
                      activeDot={{
                        r: 8,
                        stroke: "#ffffff",
                        strokeWidth: 2,
                      }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="prediction-empty">
                <Activity size={35} />
                <h3>No prediction records available</h3>
                <p>
                  No saved prediction history found for {city}.
                </p>
              </div>
            )}
          </div>

          {/* Prediction history table */}
          <div className="panel prediction-table-panel">
            <div className="panel-heading">
              <div>
                <h3>Prediction History</h3>
                <p>Previously saved AQI prediction records</p>
              </div>

              <CalendarDays size={20} color="#15803d" />
            </div>

            {predictions.length > 0 ? (
              <div className="prediction-table-wrap">
                <table className="prediction-table">
                  <thead>
                    <tr>
                      <th>Prediction Date</th>
                      <th>Predicted AQI</th>
                      <th>Category</th>
                      <th>Model</th>
                      <th>Created At</th>
                    </tr>
                  </thead>

                  <tbody>
                    {predictions.map((item) => {
                      const aqi = Number(item.predicted_aqi);

                      return (
                        <tr key={item.id}>
                          <td>
                            {formatDate(item.prediction_date)}
                          </td>

                          <td>
                            <strong>{aqi.toFixed(2)}</strong>
                          </td>

                          <td>
                            <span
                              className="prediction-category"
                              style={{
                                color: getAQIColor(aqi),
                                background: `${getAQIColor(aqi)}15`,
                              }}
                            >
                              {item.predicted_category ||
                                getAQICategory(aqi)}
                            </span>
                          </td>

                          <td>
                            {item.model_name || "Not specified"}
                          </td>

                          <td>
                            {formatDateTime(item.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="prediction-empty">
                <CalendarDays size={32} />
                <p>No saved prediction history found.</p>
              </div>
            )}
          </div>

          {/* Disclaimer */}
          <div className="prediction-disclaimer">
            <AlertCircle size={17} />

            <p>
              Predictions are generated using the Random Forest
              machine-learning model trained on historical Open-Meteo
              data. AQI values use the US AQI scale. Predictions are
              estimates, not guaranteed future measurements.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
