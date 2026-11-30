
import { useEffect, useState, useCallback } from "react";

import HistoricalData from "./pages/HistoricalData";
import AQIPrediction from "./pages/AQIPrediction";
import CityComparison from "./pages/CityComparison";
import HealthAdvice from "./pages/HealthAdvice";

import {
  LayoutDashboard,
  Activity,
  BrainCircuit,
  History,
  MapPin,
  HeartPulse,
  Wind,
  Menu,
  Bell,
  ArrowUpRight,
  Leaf,
  Search,
  RefreshCw,
  Radio,
  Clock,
} from "lucide-react";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

import {
  getCities,
  getDashboard,
  getHistorical,
  getLiveData,
  refreshLiveData,
} from "./services/api";

import "./App.css";

// =====================================
// NAVIGATION
// =====================================

const navigation = [
  { name: "Dashboard", icon: LayoutDashboard },
  { name: "Live Monitoring", icon: Activity },
  { name: "AQI Prediction", icon: BrainCircuit },
  { name: "Historical Data", icon: History },
  { name: "City Comparison", icon: MapPin },
  { name: "Health Advice", icon: HeartPulse },
];

const DEFAULT_CITIES = [
  "Chennai",
  "Bengaluru",
  "Delhi",
  "Hyderabad",
];

// =====================================
// AQI CATEGORY
// =====================================

function getAQICategory(aqi) {
  if (aqi === null || aqi === undefined || aqi === "") {
    return "Unavailable";
  }

  const value = Number(aqi);

  if (!Number.isFinite(value)) return "Unavailable";
  if (value <= 50) return "Good";
  if (value <= 100) return "Moderate";
  if (value <= 150) return "Unhealthy for Sensitive Groups";
  if (value <= 200) return "Unhealthy";
  if (value <= 300) return "Very Unhealthy";

  return "Hazardous";
}

// =====================================
// FORMAT VALUES
// =====================================

function formatValue(value) {
  if (value === null || value === undefined || value === "") {
    return "--";
  }

  return Number.isFinite(Number(value))
    ? Number(value).toFixed(2)
    : "--";
}

// =====================================
// MAIN APP
// =====================================

function App() {
  const [activePage, setActivePage] = useState("Dashboard");

  const [city, setCity] = useState("Chennai");

  const [cities, setCities] = useState(DEFAULT_CITIES);

  const [menuOpen, setMenuOpen] = useState(false);

  const [dashboardData, setDashboardData] = useState(null);

  const [historyData, setHistoryData] = useState([]);

  const [liveData, setLiveData] = useState(null);

  const [liveLoading, setLiveLoading] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const [liveError, setLiveError] = useState("");

  const [lastChecked, setLastChecked] = useState(null);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  // =====================================
  // LOAD CITIES
  // =====================================

  useEffect(() => {
    let cancelled = false;

    async function loadCities() {
      try {
        const response = await getCities();

        if (cancelled) return;

        const result = response.data;

        const cityList = Array.isArray(result)
          ? result
          : result.cities || result.data || [];

        const names = cityList
          .map((item) =>
            typeof item === "string" ? item : item.city_name
          )
          .filter(Boolean);

        if (names.length > 0) {
          setCities(names);
        }
      } catch (err) {
        console.error("Cities API error:", err);
      }
    }

    loadCities();

    return () => {
      cancelled = true;
    };
  }, []);

  // =====================================
  // LOAD DASHBOARD AND HISTORY
  // =====================================

  useEffect(() => {
    let cancelled = false;

    async function loadDashboard() {
      setLoading(true);

      setError("");

      try {
        const response = await getDashboard(city);

        if (cancelled) return;

        const result = response.data;

        console.log("Dashboard API response:", result);

        const data = result.data || result.reading || null;

        setDashboardData(data);

        if (!data) {
          setError("No air quality readings available for this city.");
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Dashboard API error:", err);

          setError(
            err.response?.data?.message ||
              "Unable to connect to Flask dashboard API."
          );

          setDashboardData(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    async function loadMonthlyHistory() {
      try {
        const response = await getHistorical(city);

        if (cancelled) return;

        const result = response.data;

        const history = Array.isArray(result)
          ? result
          : result.data || result.history || [];

        setHistoryData(
          history.map((item) => ({
            month: item.period || item.month || item.date || "",
            aqi: Number(item.avg_aqi ?? item.aqi ?? 0),
          }))
        );
      } catch (err) {
        if (!cancelled) {
          console.warn(
            "Monthly history unavailable:",
            err.message
          );

          setHistoryData([]);
        }
      }
    }

    loadDashboard();

    loadMonthlyHistory();

    return () => {
      cancelled = true;
    };
  }, [city]);

  // =====================================
  // LOAD OPEN-METEO LIVE DATA
  // =====================================

  const loadLiveData = useCallback(async () => {
    setLiveLoading(true);

    setLiveError("");

    try {
      const response = await getLiveData(city);

      const result = response.data;

      console.log("Open-Meteo live response:", result);

      setLiveData(result.data || null);

      setLastChecked(new Date());

      if (!result.data) {
        setLiveError(
          result.message || "No Open-Meteo readings available."
        );
      }
    } catch (err) {
      console.error("Open-Meteo monitoring error:", err);

      setLiveData(null);

      setLiveError(
        err.response?.data?.message ||
          "Unable to fetch Open-Meteo air quality data."
      );
    } finally {
      setLiveLoading(false);
    }
  }, [city]);

  // =====================================
  // AUTOMATIC LIVE DATA REFRESH
  // =====================================

  useEffect(() => {
    loadLiveData();

    const interval = setInterval(() => {
      loadLiveData();
    }, 60 * 60 * 1000);

    return () => clearInterval(interval);
  }, [loadLiveData]);

  // =====================================
  // MANUAL LIVE DATA REFRESH
  // =====================================

  const handleLiveRefresh = async () => {
    setRefreshing(true);

    setLiveError("");

    try {
      const response = await refreshLiveData();

      console.log("Live refresh result:", response.data);

      await loadLiveData();

      const dashboardResponse = await getDashboard(city);

      const result = dashboardResponse.data;

      setDashboardData(result.data || result.reading || null);
    } catch (err) {
      console.error("Live refresh error:", err);

      setLiveError(
        err.response?.data?.message ||
          "Unable to refresh Open-Meteo data."
      );
    } finally {
      setRefreshing(false);
    }
  };

  // =====================================
  // DASHBOARD DATA
  // =====================================

  const aqi = dashboardData?.aqi ?? null;

  const category =
    dashboardData?.aqi_category || getAQICategory(aqi);

  const stats = [
    {
      title: "PM2.5",
      value: dashboardData?.pm25,
      unit: "µg/m³",
      icon: Wind,
    },
    {
      title: "PM10",
      value: dashboardData?.pm10,
      unit: "µg/m³",
      icon: Activity,
    },
    {
      title: "Carbon Monoxide",
      value: dashboardData?.co,
      unit: "µg/m³",
      icon: Activity,
    },
    {
      title: "Nitrogen Dioxide",
      value: dashboardData?.no2,
      unit: "µg/m³",
      icon: Activity,
    },
  ];

  const liveStats = [
    {
      title: "PM2.5",
      value: liveData?.pm25,
      unit: "µg/m³",
    },
    {
      title: "PM10",
      value: liveData?.pm10,
      unit: "µg/m³",
    },
    {
      title: "Carbon Monoxide",
      value: liveData?.co,
      unit: "µg/m³",
    },
    {
      title: "Nitrogen Dioxide",
      value: liveData?.no2,
      unit: "µg/m³",
    },
    {
      title: "Sulphur Dioxide",
      value: liveData?.so2,
      unit: "µg/m³",
    },
    {
      title: "Ozone",
      value: liveData?.o3,
      unit: "µg/m³",
    },
  ];

  // =====================================
  // APP UI
  // =====================================

  return (
    <div className="app">

      {/* =====================================
          SIDEBAR
      ===================================== */}

      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>

        <div className="brand">

          <div className="brand-icon">
            <Leaf size={25} />
          </div>

          <div>
            <h2>
              AirSense <span>AI</span>
            </h2>

            <p>Smart Air Intelligence</p>
          </div>

        </div>

        <p className="nav-heading">MAIN MENU</p>

        <nav>
          {navigation.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.name}
                className={
                  activePage === item.name
                    ? "nav-item active"
                    : "nav-item"
                }
                onClick={() => {
                  setActivePage(item.name);
                  setMenuOpen(false);
                }}
              >
                <Icon size={19} />

                <span>{item.name}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">

          <div className="eco-card">
            <Leaf size={25} />

            <h4>Breathe Better</h4>

            <p>Know your air. Protect your health.</p>
          </div>

          <p className="version">AirSense AI v2.0</p>

        </div>

      </aside>

      {/* =====================================
          MAIN CONTENT
      ===================================== */}

      <main className="main-content">

        {/* =====================================
            HEADER
        ===================================== */}

        <header className="topbar">

          <div className="top-left">

            <button
              className="menu-button"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Menu />
            </button>

            <div>
              <h3>{activePage}</h3>

              <p>Environmental Intelligence Platform</p>
            </div>

          </div>

          <div className="top-actions">

            <div className="city-select">

              <MapPin size={17} />

              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
              >
                {cities.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

            </div>

            <button
              className="notification"
              aria-label="Notifications"
            >
              <Bell size={19} />
            </button>

            <div className="avatar">SK</div>

          </div>

        </header>

        {/* =====================================
            LIVE MONITORING PAGE
        ===================================== */}

        {activePage === "Live Monitoring" ? (

          <div className="dashboard">

            <section className="welcome-section">

              <div>
                <p className="eyebrow">
                  REAL-TIME ENVIRONMENTAL DATA
                </p>

                <h1>Live Air Quality Monitoring 🌿</h1>

                <p>
                  Monitor Open-Meteo air quality readings for {city}.
                </p>
              </div>

              <button
                className="outline-button"
                onClick={handleLiveRefresh}
                disabled={refreshing}
              >
                <RefreshCw
                  size={17}
                  className={refreshing ? "spin" : ""}
                />

                {refreshing
                  ? "Refreshing..."
                  : "Refresh Live Data"}
              </button>

            </section>

            <section className="info-card">

              <p>Monitoring Status</p>

              <div className="monitor-status">

                <span className="status-dot"></span>

                {liveData
                  ? "Live Source Reading Available"
                  : "Waiting for Source Data"}

              </div>

              <p className="small-muted">
                Source: Open-Meteo Air Quality API
              </p>

              <p className="small-muted">
                AQI Scale: US AQI
              </p>

              <p className="small-muted">
                <Clock size={14} />

                Last checked:{" "}
                {lastChecked
                  ? lastChecked.toLocaleTimeString()
                  : "Not checked yet"}
              </p>

              <p className="small-muted">
                Last recorded: {liveData?.time || "Unavailable"}
              </p>

            </section>

            {liveLoading && !liveData ? (

              <div className="panel">
                <h3>Loading air quality data...</h3>
                <p>Please wait.</p>
              </div>

            ) : liveError && !liveData ? (

              <div className="panel">
                <h3>Live data unavailable</h3>

                <p>{liveError}</p>

                <button
                  className="outline-button"
                  onClick={loadLiveData}
                >
                  Try Again
                </button>
              </div>

            ) : (

              <>

                <section className="aqi-grid">

                  <div className="aqi-card">

                    <div className="aqi-top">

                      <div>
                        <p>Current US AQI</p>
                        <h2>{city}</h2>
                      </div>

                      <div className="aqi-icon">
                        <Wind size={24} />
                      </div>

                    </div>

                    <div className="aqi-value">

                      <h1>{liveData?.aqi ?? "--"}</h1>

                      <span>
                        {liveData?.aqi_category || "Unavailable"}
                      </span>

                    </div>

                    <p className="aqi-note">
                      {liveData?.aqi == null
                        ? "AQI is not available in the current source response."
                        : "Current AQI estimated by Open-Meteo using the US AQI scale."}
                    </p>

                  </div>

                </section>

                <section className="stats-grid">

                  {liveStats.map((stat) => (

                    <div className="stat-card" key={stat.title}>

                      <div className="stat-header">

                        <p>{stat.title}</p>

                        <div className="stat-icon">
                          <Activity size={20} />
                        </div>

                      </div>

                      <h2>
                        {formatValue(stat.value)}

                        <span>{stat.unit}</span>
                      </h2>

                      <p className="stat-status">
                        <span className="status-dot"></span>
                        Open-Meteo reading
                      </p>

                    </div>

                  ))}

                </section>

                <section className="panel">

                  <div className="panel-heading">

                    <div>
                      <h3>Live Data Information</h3>
                      <p>Latest available air quality record</p>
                    </div>

                    <Radio color="#16a34a" />

                  </div>

                  <p>City: {city}</p>

                  <p>
                    Source: {liveData?.source || "Unavailable"}
                  </p>

                  <p>
                    AQI Scale: {liveData?.aqi_scale || "US AQI"}
                  </p>

                  <p>
                    Recorded at: {liveData?.time || "Unavailable"}
                  </p>

                  <p>
                    Data interval:{" "}
                    {liveData?.interval
                      ? `${liveData.interval} seconds`
                      : "Unavailable"}
                  </p>

                </section>

              </>

            )}

          </div>

        ) : activePage === "Dashboard" ? (

          /* =====================================
              DASHBOARD PAGE
          ===================================== */

          <div className="dashboard">

            <section className="welcome-section">

              <div>

                <p className="eyebrow">
                  AIR QUALITY OVERVIEW
                </p>

                <h1>
                  Welcome to AirSense AI <span>🌿</span>
                </h1>

                <p>
                  Monitor your environment and make healthier decisions.
                </p>

              </div>

              <div className="date-label">
                <Activity size={17} />
                Environmental Dashboard
              </div>

            </section>

            {error && (

              <div className="info-card">

                <p>Dashboard Information</p>

                <p className="small-muted">{error}</p>

              </div>

            )}

            {loading ? (

              <div className="panel">

                <h3>Loading air quality data...</h3>

                <p>
                  Please wait while we connect to the database.
                </p>

              </div>

            ) : (

              <>

                <section className="aqi-grid">

                  <div className="aqi-card">

                    <div className="aqi-top">

                      <div>
                        <p>Current US Air Quality Index</p>
                        <h2>{city}</h2>
                      </div>

                      <div className="aqi-icon">
                        <Wind size={24} />
                      </div>

                    </div>

                    <div className="aqi-value">

                      <h1>{aqi ?? "--"}</h1>

                      <span>{category}</span>

                    </div>

                    <div className="aqi-progress">

                      <div
                        style={{
                          width:
                            aqi === null
                              ? "0%"
                              : `${Math.min(
                                  (Number(aqi) / 500) * 100,
                                  100
                                )}%`,
                        }}
                      ></div>

                    </div>

                    <p className="aqi-note">

                      {aqi === null
                        ? "No air quality readings are available."
                        : `Latest recorded US AQI for ${city}.`}

                    </p>

                  </div>

                  <div className="info-card">

                    <p>Monitoring Status</p>

                    <div className="monitor-status">

                      <span className="status-dot"></span>

                      {dashboardData
                        ? "Database Reading Available"
                        : "No Readings Available"}

                    </div>

                    <p className="small-muted">

                      {dashboardData?.recorded_at
                        ? `Last recorded: ${dashboardData.recorded_at}`
                        : "Waiting for air quality readings."}

                    </p>

                    <p className="small-muted">
                      Data source: {dashboardData?.source || "Unavailable"}
                    </p>

                    <p className="small-muted">
                      AQI Scale: US AQI
                    </p>

                    <div className="status-footer">
                      <Activity size={19} />
                      MySQL Data Source
                    </div>

                  </div>

                </section>

                <section className="stats-grid">

                  {stats.map((stat) => {

                    const Icon = stat.icon;

                    return (

                      <div className="stat-card" key={stat.title}>

                        <div className="stat-header">

                          <p>{stat.title}</p>

                          <div className="stat-icon">
                            <Icon size={20} />
                          </div>

                        </div>

                        <h2>
                          {formatValue(stat.value)}
                          <span>{stat.unit}</span>
                        </h2>

                        <p className="stat-status">
                          <span className="status-dot"></span>
                          Latest database reading
                        </p>

                      </div>

                    );

                  })}

                </section>

                <section className="content-grid">

                  <div className="panel chart-panel">

                    <div className="panel-heading">

                      <div>
                        <h3>Historical AQI Trends</h3>
                        <p>Monthly averages from database</p>
                      </div>

                      <button
                        className="outline-button"
                        onClick={() =>
                          setActivePage("Historical Data")
                        }
                      >
                        View History
                        <ArrowUpRight size={15} />
                      </button>

                    </div>

                    <div className="chart">

                      {historyData.length > 0 ? (

                        <ResponsiveContainer
                          width="100%"
                          height="100%"
                        >

                          <AreaChart data={historyData}>

                            <defs>

                              <linearGradient
                                id="aqiGradient"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >

                                <stop
                                  offset="0%"
                                  stopColor="#16a34a"
                                  stopOpacity={0.3}
                                />

                                <stop
                                  offset="95%"
                                  stopColor="#16a34a"
                                  stopOpacity={0}
                                />

                              </linearGradient>

                            </defs>

                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                            />

                            <XAxis dataKey="month" />

                            <YAxis />

                            <Tooltip />

                            <Area
                              type="monotone"
                              dataKey="aqi"
                              stroke="#16a34a"
                              strokeWidth={3}
                              fill="url(#aqiGradient)"
                            />

                          </AreaChart>

                        </ResponsiveContainer>

                      ) : (

                        <p>
                          No historical AQI records available.
                        </p>

                      )}

                    </div>

                  </div>

                  <div className="panel health-panel">

                    <div className="panel-heading">

                      <div>
                        <h3>Health Recommendations</h3>
                        <p>General air quality guidance</p>
                      </div>

                      <HeartPulse color="#16a34a" />

                    </div>

                    <div className="health-item">

                      <span>🌳</span>

                      <div>
                        <h4>Outdoor Activities</h4>

                        <p>
                          {aqi === null
                            ? "Check air quality before outdoor activities."
                            : Number(aqi) <= 100
                              ? "Air quality is generally acceptable."
                              : "Consider reducing prolonged outdoor exertion."}
                        </p>
                      </div>

                    </div>

                    <div className="health-item">

                      <span>😷</span>

                      <div>
                        <h4>Sensitive Individuals</h4>

                        <p>
                          Take extra care when air quality is poor.
                        </p>
                      </div>

                    </div>

                    <div className="health-item">

                      <span>💧</span>

                      <div>
                        <h4>Stay Hydrated</h4>

                        <p>
                          Maintain healthy daily hydration.
                        </p>
                      </div>

                    </div>

                  </div>

                </section>

              </>

            )}

            <footer>
              <Leaf size={16} />

              AirSense AI – Building a cleaner and healthier environment.
            </footer>

          </div>

        ) : activePage === "AQI Prediction" ? (

          /* =====================================
              AQI PREDICTION PAGE
          ===================================== */

          <AQIPrediction city={city} />

        ) : activePage === "Historical Data" ? (

          /* =====================================
              HISTORICAL DATA PAGE
          ===================================== */

          <HistoricalData city={city} />

       
        ) : activePage === "City Comparison" ? (

          /* =====================================
              CITY COMPARISON PAGE
          ===================================== */

          <CityComparison />

        ) : activePage === "Health Advice" ? (

          /* =====================================
              HEALTH ADVICE PAGE
          ===================================== */

          <HealthAdvice city={city} />

        ) : (

          /* =====================================
              OTHER MODULES
          ===================================== */

          <div className="coming-soon">

            <div className="coming-icon">
              <Search size={32} />
            </div>

            <h2>{activePage}</h2>

            <p>
              This module will be developed in the next stages.
            </p>

            <button
              onClick={() => setActivePage("Dashboard")}
            >
              Back to Dashboard
            </button>

          </div>

        )}


      </main>

    </div>
  );
}

export default App;
