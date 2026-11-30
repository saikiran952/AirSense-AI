
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Baby,
  CheckCircle,
  Clock,
  HeartPulse,
  Leaf,
  RefreshCw,
  ShieldCheck,
  Sun,
  Wind,
} from "lucide-react";

import { getLiveData } from "../services/api";

import "./HealthAdvice.css";

function getAQIInfo(aqi) {
  if (aqi == null || !Number.isFinite(Number(aqi))) {
    return {
      category: "Unavailable",
      color: "#64748b",
      background: "#f1f5f9",
      risk: "Unable to determine",
      description: "Current AQI data is unavailable.",
    };
  }

  const value = Number(aqi);

  if (value <= 50) {
    return {
      category: "Good",
      color: "#15803d",
      background: "#dcfce7",
      risk: "Low",
      description: "Air quality is satisfactory with little or no risk.",
    };
  }

  if (value <= 100) {
    return {
      category: "Moderate",
      color: "#a16207",
      background: "#fef3c7",
      risk: "Moderate",
      description:
        "Air quality is acceptable. Unusually sensitive people may experience minor effects.",
    };
  }

  if (value <= 150) {
    return {
      category: "Unhealthy for Sensitive Groups",
      color: "#c2410c",
      background: "#ffedd5",
      risk: "Increased for sensitive groups",
      description:
        "Sensitive individuals may experience health effects.",
    };
  }

  if (value <= 200) {
    return {
      category: "Unhealthy",
      color: "#dc2626",
      background: "#fee2e2",
      risk: "High",
      description:
        "Everyone may begin to experience health effects. Sensitive groups may experience more serious effects.",
    };
  }

  if (value <= 300) {
    return {
      category: "Very Unhealthy",
      color: "#7e22ce",
      background: "#f3e8ff",
      risk: "Very high",
      description:
        "Health alert: everyone may experience more serious health effects.",
    };
  }

  return {
    category: "Hazardous",
    color: "#7f1d1d",
    background: "#fee2e2",
    risk: "Severe",
    description:
      "Health warning: everyone should avoid outdoor exposure.",
  };
}

function getHealthRecommendations(aqi) {
  if (aqi == null || !Number.isFinite(Number(aqi))) {
    return {
      level: "Unavailable",
      activities: [
        "Check the latest air quality reading before going outdoors.",
        "Avoid making decisions based on outdated AQI information.",
      ],
      general: [
        "Keep checking air quality updates.",
        "Follow local public-health advisories.",
      ],
    };
  }

  const value = Number(aqi);

  if (value <= 50) {
    return {
      level: "Low risk",
      activities: [
        "Outdoor walking and exercise are generally suitable.",
        "Normal outdoor activities can continue.",
        "Keep monitoring changes in air quality.",
      ],
      general: [
        "Maintain normal daily activities.",
        "Continue healthy habits and hydration.",
        "Sensitive individuals should follow their usual care plans.",
      ],
    };
  }

  if (value <= 100) {
    return {
      level: "Moderate risk",
      activities: [
        "Most people can continue normal outdoor activities.",
        "Unusually sensitive people should consider reducing prolonged or intense outdoor exertion.",
        "Take breaks if you experience discomfort.",
      ],
      general: [
        "Monitor symptoms such as coughing or breathing discomfort.",
        "Sensitive individuals should pay attention to local advisories.",
        "Check AQI again before extended outdoor activities.",
      ],
    };
  }

  if (value <= 150) {
    return {
      level: "Sensitive groups should take care",
      activities: [
        "Children, older adults and people with heart or lung conditions should reduce prolonged outdoor exertion.",
        "Choose lighter indoor activities when possible.",
        "Reschedule strenuous outdoor exercise if practical.",
      ],
      general: [
        "Keep prescribed medication accessible if applicable.",
        "Watch for coughing, wheezing or breathing discomfort.",
        "Consider a well-fitted particulate respirator if outdoor exposure is unavoidable.",
      ],
    };
  }

  if (value <= 200) {
    return {
      level: "High health risk",
      activities: [
        "Reduce prolonged or intense outdoor exercise.",
        "Sensitive groups should avoid strenuous outdoor activities.",
        "Move exercise and activities indoors where air is cleaner.",
      ],
      general: [
        "Keep windows and doors closed when outdoor air is polluted, if indoor air is cleaner.",
        "Use suitable indoor air filtration if available.",
        "Seek medical advice if symptoms worsen.",
      ],
    };
  }

  if (value <= 300) {
    return {
      level: "Very high health risk",
      activities: [
        "Avoid prolonged outdoor activities.",
        "Everyone should reduce outdoor exertion.",
        "Sensitive groups should remain indoors in cleaner air.",
      ],
      general: [
        "Keep doors and windows closed when outdoor air is polluted.",
        "Use an effective air purifier if available.",
        "Follow local health advisories.",
      ],
    };
  }

  return {
    level: "Severe health risk",
    activities: [
      "Avoid outdoor physical activity.",
      "Remain indoors in cleaner air.",
      "Avoid unnecessary travel and outdoor exposure.",
    ],
    general: [
      "Keep windows and doors closed when outdoor air is polluted.",
      "Use suitable indoor air filtration if available.",
      "Follow official public-health instructions.",
      "Seek medical care for severe breathing difficulty or chest pain.",
    ],
  };
}

function HealthAdvice({ city = "Chennai" }) {
  const [reading, setReading] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const loadHealthData = useCallback(async () => {
    setError("");

    try {
      const response = await getLiveData(city);
      const result = response.data;

      if (!result.data) {
        throw new Error(
          result.message || "No live air quality reading available."
        );
      }

      setReading(result.data);
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Health advice API error:", err);

      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to load current air quality data."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [city]);

  useEffect(() => {
    setLoading(true);
    setReading(null);
    loadHealthData();
  }, [loadHealthData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadHealthData();
  };

  const aqi = reading?.aqi != null ? Number(reading.aqi) : null;
  const aqiInfo = getAQIInfo(aqi);
  const recommendations = getHealthRecommendations(aqi);

  const pollutants = [
    { name: "PM2.5", value: reading?.pm25, unit: "µg/m³" },
    { name: "PM10", value: reading?.pm10, unit: "µg/m³" },
    { name: "Carbon Monoxide", value: reading?.co, unit: "µg/m³" },
    { name: "Nitrogen Dioxide", value: reading?.no2, unit: "µg/m³" },
    { name: "Sulphur Dioxide", value: reading?.so2, unit: "µg/m³" },
    { name: "Ozone", value: reading?.o3, unit: "µg/m³" },
  ];

  const sensitiveGroups = [
    {
      icon: Baby,
      title: "Children",
      description:
        "Children may be more affected by polluted air. Reduce strenuous outdoor play when AQI is elevated.",
    },
    {
      icon: HeartPulse,
      title: "Older adults",
      description:
        "Older adults should pay attention to air-quality alerts and limit outdoor exertion during unhealthy conditions.",
    },
    {
      icon: Wind,
      title: "People with heart or lung conditions",
      description:
        "Follow your healthcare professional's advice and reduce exposure when air quality deteriorates.",
    },
  ];

  return (
    <div className="health-advice-page">

      <section className="health-welcome">
        <div>
          <p className="health-eyebrow">
            PERSONAL AIR QUALITY GUIDANCE
          </p>

          <h1>Health Advice & Protection</h1>

          <p>
            Understand air quality risks and take precautions
            to protect your health in {city}.
          </p>
        </div>

        <button
          className="health-refresh-button"
          onClick={handleRefresh}
          disabled={refreshing || loading}
        >
          <RefreshCw
            size={17}
            className={refreshing ? "health-spin" : ""}
          />

          {refreshing ? "Refreshing..." : "Refresh Advice"}
        </button>
      </section>

      {error && (
        <div className="health-error">
          <AlertTriangle size={19} />

          <div>
            <strong>Live air quality unavailable</strong>
            <p>{error}</p>
          </div>

          <button onClick={handleRefresh}>
            Try Again
          </button>
        </div>
      )}

      {loading ? (
        <div className="health-loading">
          <RefreshCw size={28} className="health-spin" />
          <p>Loading current air quality and health advice...</p>
        </div>
      ) : (
        <>
          {/* CURRENT AQI */}

          <section className="health-current-card">
            <div className="health-current-info">
              <div className="health-card-label">
                <Activity size={17} />
                CURRENT AIR QUALITY
              </div>

              <h2>{city}</h2>

              <p>{aqiInfo.description}</p>

              <div
                className="health-category-badge"
                style={{
                  color: aqiInfo.color,
                  background: aqiInfo.background,
                }}
              >
                {aqiInfo.category}
              </div>
            </div>

            <div className="health-aqi-display">
              <span>US AQI</span>

              <strong
                style={{ color: aqiInfo.color }}
              >
                {aqi ?? "--"}
              </strong>

              <span>Health risk: {aqiInfo.risk}</span>
            </div>
          </section>

          {/* MAIN RECOMMENDATIONS */}

          <section className="health-section">
            <div className="health-section-heading">
              <div>
                <h3>
                  <ShieldCheck size={20} />
                  Recommended Precautions
                </h3>

                <p>
                  Recommendations based on the current US AQI reading.
                </p>
              </div>
            </div>

            <div className="health-recommendation-grid">
              <div className="health-recommendation-card">
                <div className="health-recommendation-icon green">
                  <Wind size={22} />
                </div>

                <h4>Outdoor Activities</h4>

                <span className="health-risk-label">
                  {recommendations.level}
                </span>

                <ul>
                  {recommendations.activities.map((item, index) => (
                    <li key={index}>
                      <CheckCircle size={15} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="health-recommendation-card">
                <div className="health-recommendation-icon blue">
                  <HeartPulse size={22} />
                </div>

                <h4>Daily Health Protection</h4>

                <span className="health-risk-label">
                  Practical guidance
                </span>

                <ul>
                  {recommendations.general.map((item, index) => (
                    <li key={index}>
                      <CheckCircle size={15} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* SENSITIVE GROUPS */}

          <section className="health-section">
            <div className="health-section-heading">
              <div>
                <h3>
                  <HeartPulse size={20} />
                  Advice for Sensitive Groups
                </h3>

                <p>
                  People who may be more affected by air pollution.
                </p>
              </div>
            </div>

            <div className="health-sensitive-grid">
              {sensitiveGroups.map((group) => {
                const Icon = group.icon;

                return (
                  <div
                    className="health-sensitive-card"
                    key={group.title}
                  >
                    <div className="health-sensitive-icon">
                      <Icon size={23} />
                    </div>

                    <h4>{group.title}</h4>

                    <p>{group.description}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* POLLUTANT INFORMATION */}

          <section className="health-section">
            <div className="health-section-heading">
              <div>
                <h3>
                  <Activity size={20} />
                  Current Pollutant Readings
                </h3>

                <p>
                  Available pollutant measurements from Open-Meteo.
                </p>
              </div>
            </div>

            <div className="health-pollutant-grid">
              {pollutants.map((pollutant) => (
                <div
                  className="health-pollutant-card"
                  key={pollutant.name}
                >
                  <span>{pollutant.name}</span>

                  <strong>
                    {pollutant.value == null ||
                    !Number.isFinite(Number(pollutant.value))
                      ? "--"
                      : Number(pollutant.value).toFixed(2)}
                  </strong>

                  <small>{pollutant.unit}</small>
                </div>
              ))}
            </div>
          </section>

          {/* HEALTH TIPS */}

          <section className="health-tips-panel">
            <div className="health-tips-heading">
              <div className="health-tips-icon">
                <Leaf size={24} />
              </div>

              <div>
                <h3>Everyday Air Protection Tips</h3>
                <p>
                  Simple ways to reduce exposure to air pollution.
                </p>
              </div>
            </div>

            <div className="health-tips-grid">
              <div>
                <Sun size={20} />
                <strong>Check AQI</strong>
                <p>Check air quality before outdoor exercise.</p>
              </div>

              <div>
                <Wind size={20} />
                <strong>Cleaner Indoor Air</strong>
                <p>Use appropriate indoor filtration when available.</p>
              </div>

              <div>
                <ShieldCheck size={20} />
                <strong>Reduce Exposure</strong>
                <p>Avoid heavily polluted outdoor areas when possible.</p>
              </div>

              <div>
                <Clock size={20} />
                <strong>Stay Updated</strong>
                <p>Follow air-quality alerts and public-health advice.</p>
              </div>
            </div>
          </section>

          {/* DATA SOURCE AND DISCLAIMER */}

          <div className="health-source">
            <div>
              <CheckCircle size={17} />

              <span>
                Data source: Open-Meteo Air Quality API
              </span>
            </div>

            <span>
              Last checked:{" "}
              {lastUpdated
                ? lastUpdated.toLocaleTimeString()
                : "Unavailable"}
            </span>
          </div>

          <div className="health-disclaimer">
            <AlertTriangle size={19} />

            <p>
              <strong>Health information disclaimer:</strong>{" "}
              These are general precautions based on US AQI categories,
              not a medical diagnosis. Air quality readings are
              model-based estimates and may differ from local
              monitoring stations. Follow official local health
              advisories and consult a healthcare professional
              about personal medical concerns.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default HealthAdvice;
