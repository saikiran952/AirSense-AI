
import axios from "axios";

const API = axios.create({
  baseURL: "http://127.0.0.1:5000/api",
  timeout: 60000,
});

// ===============================
// CITIES
// ===============================
export const getCities = () => API.get("/cities");

// ===============================
// DASHBOARD
// ===============================
export const getDashboard = (city = "Chennai") =>
  API.get("/dashboard", {
    params: { city },
  });

// ===============================
// HISTORICAL MONTHLY DATA
// ===============================
export const getHistorical = (city = "Chennai") =>
  API.get("/historical", {
    params: {
      city,
      group: "month",
    },
  });

// ===============================
// HISTORICAL DATA FROM XKDR API
// ===============================
export const getHistoricalMeasurements = ({
  city = "Chennai",
  parameter = "PM2.5",
  start = "2024-01-01",
  end = "2024-01-01",
  agg = "hourly",
  limit = 1000,
} = {}) =>
  API.get("/historical/data", {
    params: {
      city,
      parameter,
      start,
      end,
      agg,
      limit,
    },
  });

// ===============================
// HISTORICAL DATA FROM MYSQL
// ===============================
export const getStoredHistoricalMeasurements = ({
  city = "Chennai",
  parameter = "PM2.5",
  start = "2024-01-01",
  end = "2024-01-01",
  station = "",
  limit = 5000,
} = {}) =>
  API.get("/historical/stored", {
    params: {
      city,
      parameter,
      start,
      end,
      station: station || undefined,
      limit,
    },
  });

// ===============================
// AQI PREDICTIONS
// ===============================
export const getPredictions = (city = "Chennai") =>
  API.get("/predictions", {
    params: { city },
  });

// ===============================
// LIVE AIR QUALITY - OPEN-METEO
// ===============================
export const getLiveData = (city = "Chennai") =>
  API.get(`/live/${encodeURIComponent(city)}`);

// ===============================
// REFRESH LIVE DATA FOR ALL CITIES
// ===============================
export const refreshLiveData = () =>
  API.post("/live/refresh");

// ===============================
// CITY COMPARISON
// ===============================
export const getCityComparison = async () => {
  const cities = [
    "Chennai",
    "Bengaluru",
    "Delhi",
    "Hyderabad",
  ];

  return Promise.all(
    cities.map(async (city) => {
      const response = await getLiveData(city);

      return {
        city,
        ...response.data,
      };
    })
  );
};

// ===============================
// DEFAULT API EXPORT
// ===============================
export default API;
