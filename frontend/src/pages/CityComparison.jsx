
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  RefreshCw,
  TrendingUp,
  Wind,
  MapPin,
} from "lucide-react";

import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

import {
  getLiveData,
  refreshLiveData,
} from "../services/api";

const CITIES = [
  "Chennai",
  "Bengaluru",
  "Delhi",
  "Hyderabad",
];

const POLLUTANTS = [
  { key: "pm25", label: "PM2.5" },
  { key: "pm10", label: "PM10" },
  { key: "co", label: "CO" },
  { key: "no2", label: "NO₂" },
  { key: "so2", label: "SO₂" },
  { key: "o3", label: "O₃" },
];

const getCategory = (aqi) => {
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

const getReading = (response) => {
  const body = response?.data ?? response;

  if (!body) return null;

  // Support common Flask response structures.
  const reading =
    body.data && !Array.isArray(body.data)
      ? body.data
      : body.reading || body;

  return {
    city: reading.city || body.city,
    aqi: reading.aqi ?? reading.current_aqi ?? body.aqi,
    aqi_category:
      reading.aqi_category ||
      reading.category ||
      body.aqi_category,
    pm25: reading.pm25 ?? reading["PM2.5"],
    pm10: reading.pm10 ?? reading["PM10"],
    co: reading.co ?? reading.CO,
    no2: reading.no2 ?? reading.NO2,
    so2: reading.so2 ?? reading.SO2,
    o3: reading.o3 ?? reading.O3,
    temperature: reading.temperature,
    humidity: reading.humidity,
    recorded_at:
      reading.recorded_at ||
      reading.timestamp ||
      body.recorded_at,
    source: reading.source || body.source || "OPEN_METEO",
  };
};

const formatDateTime = (value) => {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const displayValue = (value) => {
  if (value === null || value === undefined || value === "") {
    return "--";
  }

  const number = Number(value);

  return Number.isFinite(number) ? number.toFixed(2) : "--";
};

export default function CityComparison() {
  const [cityData, setCityData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadComparison = useCallback(async () => {
    setError("");

    const results = await Promise.allSettled(
      CITIES.map(async (city) => {
        const response = await getLiveData(city);
        const reading = getReading(response);

        return {
          city,
          ...reading,
        };
      })
    );

    const successful = [];
    const failed = [];

    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        successful.push(result.value);
      } else {
        failed.push(CITIES[index]);
      }
    });

    setCityData(successful);

    if (failed.length === CITIES.length) {
      setError(
        "Unable to load live air-quality data. Check your Flask backend."
      );
    } else if (failed.length > 0) {
      setError(
        `Live data unavailable for: ${failed.join(", ")}. Other cities loaded successfully.`
      );
    }
  }, []);

  useEffect(() => {
    const initialize = async () => {
      try {
        setLoading(true);
        await loadComparison();
      } finally {
        setLoading(false);
      }
    };

    initialize();
  }, [loadComparison]);

  const handleRefresh = async () => {
    try {
      setRefreshing(true);
      setError("");

      await refreshLiveData();
      await loadComparison();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to refresh live data."
      );
    } finally {
      setRefreshing(false);
    }
  };

  const validCities = useMemo(() => {
    return cityData
      .filter(
        (item) =>
          item.aqi !== null &&
          item.aqi !== undefined &&
          Number.isFinite(Number(item.aqi))
      )
      .sort((a, b) => Number(a.aqi) - Number(b.aqi));
  }, [cityData]);

  const aqiChartData = useMemo(() => {
    return validCities.map((item) => ({
      city: item.city,
      aqi: Number(item.aqi),
      fill: getAQIColor(Number(item.aqi)),
    }));
  }, [validCities]);

  const pollutantChartData = useMemo(() => {
    return POLLUTANTS.map((pollutant) => {
      const row = { pollutant: pollutant.label };

      cityData.forEach((city) => {
        const value = city[pollutant.key];

        row[city.city] =
          value === null || value === undefined || value === ""
            ? null
            : Number(value);
      });

      return row;
    });
  }, [cityData]);

  const bestCity = validCities[0];
  const worstCity = validCities[validCities.length - 1];

  const averageAQI = validCities.length
    ? validCities.reduce(
        (sum, item) => sum + Number(item.aqi),
        0
      ) / validCities.length
    : null;

  return (
    <div className="dashboard city-comparison-page">
      {/* Header */}
      <div className="welcome-section">
        <div>
          <p className="eyebrow">CITY-WISE AIR QUALITY ANALYSIS</p>
          <h1>City Comparison</h1>
          <p>
            Compare real-time Open-Meteo air-quality estimates
            across four Indian cities.
          </p>
        </div>

        <button
          className="comparison-refresh"
          onClick={handleRefresh}
          disabled={loading || refreshing}
        >
          <RefreshCw
            size={16}
            className={refreshing ? "spin" : ""}
          />
          {refreshing ? "Refreshing..." : "Refresh All Cities"}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="comparison-error">
          <AlertCircle size={19} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="comparison-loading">
          <RefreshCw size={30} className="spin" />
          <p>Loading city comparison...</p>
        </div>
      ) : (
        <>
          {/* Summary cards */}
          <div className="comparison-summary-grid">
            <div className="comparison-summary-card">
              <div className="comparison-icon">
                <MapPin size={21} />
              </div>
              <p>Supported Cities</p>
              <h2>{cityData.length} / 4</h2>
              <span>City data responses</span>
            </div>

            <div className="comparison-summary-card">
              <div className="comparison-icon">
                <Activity size={21} />
              </div>
              <p>Average City AQI</p>
              <h2>
                {averageAQI !== null
                  ? averageAQI.toFixed(2)
                  : "--"}
              </h2>
              <span>Across available cities</span>
            </div>

            <div className="comparison-summary-card">
              <div className="comparison-icon">
                <Wind size={21} />
              </div>
              <p>Cleanest City</p>
              <h2 className="comparison-city-name">
                {bestCity?.city || "--"}
              </h2>
              <span>
                {bestCity
                  ? `AQI ${Number(bestCity.aqi).toFixed(0)} · ${getCategory(Number(bestCity.aqi))}`
                  : "No data available"}
              </span>
            </div>

            <div className="comparison-summary-card">
              <div className="comparison-icon">
                <TrendingUp size={21} />
              </div>
              <p>Highest AQI</p>
              <h2 className="comparison-city-name">
                {worstCity?.city || "--"}
              </h2>
              <span>
                {worstCity
                  ? `AQI ${Number(worstCity.aqi).toFixed(0)} · ${getCategory(Number(worstCity.aqi))}`
                  : "No data available"}
              </span>
            </div>
          </div>

          {/* City comparison cards */}
          <section className="comparison-section">
            <div className="comparison-section-heading">
              <div>
                <h3>Live City AQI Comparison</h3>
                <p>Current available readings for each city</p>
              </div>
              <span className="comparison-scale">US AQI</span>
            </div>

            <div className="comparison-city-grid">
              {CITIES.map((cityName) => {
                const city = cityData.find(
                  (item) => item.city === cityName
                );

                const aqi =
                  city?.aqi !== null &&
                  city?.aqi !== undefined
                    ? Number(city.aqi)
                    : null;

                return (
                  <div
                    className="comparison-city-card"
                    key={cityName}
                  >
                    <div className="comparison-city-top">
                      <div>
                        <h3>{cityName}</h3>
                        <span>India</span>
                      </div>

                      <MapPin size={19} />
                    </div>

                    {aqi !== null && Number.isFinite(aqi) ? (
                      <>
                        <div
                          className="comparison-city-aqi"
                          style={{ color: getAQIColor(aqi) }}
                        >
                          {aqi.toFixed(0)}
                        </div>

                        <span
                          className="comparison-category"
                          style={{
                            color: getAQIColor(aqi),
                            background: `${getAQIColor(aqi)}15`,
                          }}
                        >
                          {getCategory(aqi)}
                        </span>

                        <div className="comparison-city-pollutants">
                          <div>
                            <span>PM2.5</span>
                            <strong>{displayValue(city.pm25)}</strong>
                          </div>
                          <div>
                            <span>PM10</span>
                            <strong>{displayValue(city.pm10)}</strong>
                          </div>
                          <div>
                            <span>CO</span>
                            <strong>{displayValue(city.co)}</strong>
                          </div>
                          <div>
                            <span>NO₂</span>
                            <strong>{displayValue(city.no2)}</strong>
                          </div>
                        </div>

                        <p className="comparison-recorded">
                          Updated: {formatDateTime(city.recorded_at)}
                        </p>
                      </>
                    ) : (
                      <div className="comparison-no-data">
                        <AlertCircle size={23} />
                        <strong>Data unavailable</strong>
                        <span>Refresh live monitoring</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* AQI chart */}
          <section className="panel comparison-chart-panel">
            <div className="panel-heading">
              <div>
                <h3>City-wise AQI Levels</h3>
                <p>Lower AQI indicates better air quality</p>
              </div>
              <span className="comparison-scale">US AQI</span>
            </div>

            {aqiChartData.length > 0 ? (
              <div className="comparison-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={aqiChartData}
                    margin={{
                      top: 15,
                      right: 20,
                      left: 5,
                      bottom: 5,
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e8eee8"
                    />
                    <XAxis
                      dataKey="city"
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, "auto"]}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `${Number(value).toFixed(2)} AQI`,
                        "US AQI",
                      ]}
                    />
                    <Bar
                      dataKey="aqi"
                      name="AQI"
                      radius={[7, 7, 0, 0]}
                      fill="#16a34a"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="comparison-empty">
                No AQI data available for charting.
              </div>
            )}
          </section>

          {/* Pollutant chart */}
          <section className="panel comparison-chart-panel">
            <div className="panel-heading">
              <div>
                <h3>Pollutant-wise Comparison</h3>
                <p>
                  Compare pollutant concentrations across cities
                </p>
              </div>
              <span className="comparison-scale">μg/m³</span>
            </div>

            {validCities.length > 0 ? (
              <div className="comparison-chart comparison-pollutant-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={pollutantChartData}
                    margin={{
                      top: 15,
                      right: 20,
                      left: 5,
                      bottom: 5,
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e8eee8"
                    />
                    <XAxis
                      dataKey="pollutant"
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip />
                    <Legend />

                    <Bar
                      dataKey="Chennai"
                      fill="#16a34a"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="Bengaluru"
                      fill="#0ea5e9"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="Delhi"
                      fill="#9333ea"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="Hyderabad"
                      fill="#f59e0b"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="comparison-empty">
                No pollutant data available.
              </div>
            )}
          </section>

          {/* City ranking */}
          <section className="panel comparison-ranking-panel">
            <div className="panel-heading">
              <div>
                <h3>City AQI Ranking</h3>
                <p>Ranked from lowest to highest AQI</p>
              </div>
              <TrendingUp size={21} color="#15803d" />
            </div>

            {validCities.length > 0 ? (
              <div className="comparison-ranking-list">
                {validCities.map((city, index) => {
                  const aqi = Number(city.aqi);

                  return (
                    <div
                      className="comparison-ranking-row"
                      key={city.city}
                    >
                      <div className="comparison-rank">
                        {index + 1}
                      </div>

                      <div className="comparison-rank-city">
                        <strong>{city.city}</strong>
                        <span>{getCategory(aqi)}</span>
                      </div>

                      <div className="comparison-rank-bar">
                        <div
                          className="comparison-rank-fill"
                          style={{
                            width: `${Math.min((aqi / 500) * 100, 100)}%`,
                            background: getAQIColor(aqi),
                          }}
                        />
                      </div>

                      <strong className="comparison-rank-aqi">
                        {aqi.toFixed(0)}
                      </strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="comparison-empty">
                No city rankings available.
              </div>
            )}
          </section>

          {/* Source note */}
          <div className="comparison-disclaimer">
            <AlertCircle size={17} />
            <p>
              Data source: Open-Meteo Air Quality API. Live values
              are model-based estimates and may differ from physical
              monitoring station measurements. AQI values use the
              US AQI scale. Pollutant concentrations are displayed
              in the units returned by the API.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
