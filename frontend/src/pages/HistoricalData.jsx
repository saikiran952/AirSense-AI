
import { useEffect, useMemo, useState } from "react";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

import { getStoredHistoricalMeasurements } from "../services/api";

const POLLUTANTS = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3"];

export default function HistoricalData({ city }) {
  const [parameter, setParameter] = useState("PM2.5");

  const [start, setStart] = useState("2024-01-01");
  const [end, setEnd] = useState("2024-01-01");

  const [station, setStation] = useState("all");

  const [records, setRecords] = useState([]);
  const [availableStations, setAvailableStations] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState("MySQL Historical Database");

  // Load data from MySQL
  const loadData = async () => {
    if (start > end) {
      setError("Start date cannot be after end date.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await getStoredHistoricalMeasurements({
        city,
        parameter,
        start,
        end,
        limit: 10000,
      });

      const result = response.data;

      if (result.status !== "success") {
        throw new Error(
          result.message || "Unable to load historical data."
        );
      }

      setRecords(Array.isArray(result.data) ? result.data : []);

      setAvailableStations(
        Array.isArray(result.stations) ? result.stations : []
      );

      setSource(result.source || "MySQL Historical Database");
      setStation("all");

    } catch (err) {
      setRecords([]);
      setAvailableStations([]);

      setError(
        err.response?.data?.message ||
        err.message ||
        "Unable to connect to historical database."
      );

    } finally {
      setLoading(false);
    }
  };

  // Reload when the selected city changes
  useEffect(() => {
    loadData();
  }, [city]);

  // Filter and prepare chart records
  const filteredRecords = useMemo(() => {
    const selectedRecords =
      station === "all"
        ? records
        : records.filter(
            (item) => item.station_id === station
          );

    return selectedRecords
      .filter(
        (item) =>
          item.mean_value !== null &&
          item.mean_value !== undefined
      )
      .map((item) => ({
        ...item,
        value: Number(item.mean_value),
        time: String(item.period_start || "").replace("T", " "),
      }))
      .sort((a, b) => a.time.localeCompare(b.time));

  }, [records, station]);

  // Measurement unit
  const unit =
    records.find((item) => item.unit)?.unit || "";

  return (
    <div className="dashboard historical-page">

      {/* PAGE HEADER */}
      <section className="welcome-section">
        <div>
          <p className="eyebrow">
            AIR QUALITY ANALYTICS
          </p>

          <h1>Historical Air Quality Data</h1>

          <p>
            Explore stored historical pollutant measurements for {city}.
          </p>
        </div>
      </section>

      {/* FILTER SECTION */}
      <section className="panel historical-filters">

        <div className="panel-heading">
          <div>
            <h3>Data Filters</h3>
            <p>
              Select pollutant and historical date range.
            </p>
          </div>
        </div>

        <div className="historical-filter-grid">

          <label>
            Pollutant

            <select
              value={parameter}
              onChange={(e) => setParameter(e.target.value)}
            >
              {POLLUTANTS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label>
            Start Date

            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>

          <label>
            End Date

            <input
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>

          <button
            className="outline-button"
            onClick={loadData}
            disabled={loading}
          >
            {loading ? "Loading..." : "Load Historical Data"}
          </button>

        </div>
      </section>

      {/* ERROR MESSAGE */}
      {error && (
        <section className="info-card">
          <h3>Data Loading Error</h3>
          <p className="small-muted">{error}</p>
        </section>
      )}

      {loading ? (
        <section className="panel">
          <h3>Loading historical measurements...</h3>
          <p>Please wait while we retrieve records from MySQL.</p>
        </section>
      ) : (
        <>

          {/* STATISTICS */}
          <section className="stats-grid">

            <div className="stat-card">
              <div className="stat-header">
                <p>Total Records</p>
              </div>

              <h2>{records.length}</h2>

              <p className="stat-status">
                Historical measurements
              </p>
            </div>

            <div className="stat-card">
              <div className="stat-header">
                <p>Monitoring Stations</p>
              </div>

              <h2>{availableStations.length}</h2>

              <p className="stat-status">
                Available stations
              </p>
            </div>

            <div className="stat-card">
              <div className="stat-header">
                <p>Pollutant</p>
              </div>

              <h2>{parameter}</h2>

              <p className="stat-status">
                Selected parameter
              </p>
            </div>

            <div className="stat-card">
              <div className="stat-header">
                <p>Data Source</p>
              </div>

              <h2>MySQL</h2>

              <p className="stat-status">
                Stored historical database
              </p>
            </div>

          </section>

          {/* HISTORICAL CHART */}
          <section className="panel">

            <div className="panel-heading">
              <div>
                <h3>Station-wise Measurement Trend</h3>

                <p>
                  {parameter} concentration over time (
                  {unit || "unit not supplied"})
                </p>
              </div>
            </div>

            {/* STATION FILTER */}
            <label className="station-filter">
              Select Monitoring Station

              <select
                value={station}
                onChange={(e) => setStation(e.target.value)}
              >
                <option value="all">
                  All stations (individual records)
                </option>

                {availableStations.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            {/* CHART */}
            <div className="chart historical-chart">

              {filteredRecords.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">

                  <LineChart data={filteredRecords}>

                    <CartesianGrid strokeDasharray="3 3" />

                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 11 }}
                    />

                    <YAxis />

                    <Tooltip />

                    <Line
                      type="monotone"
                      dataKey="value"
                      name={`${parameter} mean`}
                      stroke="#16a34a"
                      strokeWidth={2}
                      dot={false}
                    />

                  </LineChart>

                </ResponsiveContainer>
              ) : (
                <p>
                  No measurement records available for this selection.
                </p>
              )}

            </div>

            <p className="small-muted">
              Note: When All stations is selected, records from
              different stations are shown together. This is not
              a city-wide average.
            </p>

          </section>

          {/* HISTORICAL DATA TABLE */}
          <section className="panel">

            <div className="panel-heading">
              <div>
                <h3>Historical Measurement Records</h3>

                <p>
                  Station-level readings retrieved from MySQL.
                </p>
              </div>
            </div>

            <div className="historical-table-wrap">

              <table className="historical-table">

                <thead>
                  <tr>
                    <th>Station ID</th>
                    <th>Date &amp; Time</th>
                    <th>Mean</th>
                    <th>Minimum</th>
                    <th>Maximum</th>
                    <th>Samples</th>
                  </tr>
                </thead>

                <tbody>

                  {records.map((item, index) => (
                    <tr
                      key={`${item.station_id}-${item.period_start}-${index}`}
                    >
                      <td>{item.station_id || "--"}</td>

                      <td>{item.period_start || "--"}</td>

                      <td>{item.mean_value ?? "--"}</td>

                      <td>{item.min_value ?? "--"}</td>

                      <td>{item.max_value ?? "--"}</td>

                      <td>{item.sample_count ?? "--"}</td>
                    </tr>
                  ))}

                </tbody>

              </table>

              {records.length === 0 && (
                <p>No historical records to display.</p>
              )}

            </div>

          </section>

          {/* SOURCE INFORMATION */}
          <p className="small-muted">
            Source: {source}. Historical measurements only;
            these readings are not live CPCB measurements.
          </p>

        </>
      )}

    </div>
  );
}
