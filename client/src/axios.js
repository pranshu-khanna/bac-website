import axios from "axios";
import { beginRequest, endRequest, isAdminPortalPath } from "./utils/loadingTracker";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("bac-token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Drives the loading indicator on /admin only. Pass `{ silent: true }` to skip it
  // (type-ahead search, fire-and-forget logging).
  if (!config.silent && isAdminPortalPath(window.location.pathname)) {
    config.loadingId = beginRequest(config.method);
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    endRequest(response.config?.loadingId);
    return response;
  },
  (error) => {
    endRequest(error.config?.loadingId);
    return Promise.reject(error);
  },
);

export default api;
