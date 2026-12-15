import axios from "axios";
import { CHANGE_PASSWORD_URL, PASSWORD_CHANGE_REQUIRED, clearSession } from "./utils/auth";

// Smart API URL detection - works in both local and production
// Development: Uses VITE_API_URL from .env.development or defaults to localhost:8000
// Production: Uses VITE_API_URL from .env.production or auto-detects from current domain
const getApiUrl = () => {
  // If VITE_API_URL is set, use it
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  
  // In production (built app), use relative path /api (Nginx will proxy)
  if (import.meta.env.PROD) {
    return '/api';
  }
  
  // In development, default to localhost
  return 'http://127.0.0.1:8000';
};

const API = axios.create({
  baseURL: getApiUrl(),
  headers: { "Content-Type": "application/json" },
});

// Automatically attach JWT token to every request
API.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Let the browser set multipart boundary — a manual Content-Type breaks uploads
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }
  return config;
});

// Redirect to login when the session expires or token is rejected
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url || "";
      // Session check only — do not wipe token; page handles fallback admin detection
      if (requestUrl.includes("/auth/me")) {
        return Promise.reject(error);
      }
      // Wrong password on the login form — keep the page as-is; don't treat it as a session expiry.
      if (requestUrl.includes("/auth/login") || requestUrl.includes("/auth/signup")) {
        return Promise.reject(error);
      }
      clearSession();
      if (window.location.pathname !== "/") {
        window.location.href = "/";
      }
    }
    if (
      error.response?.status === 403 &&
      error.response?.data?.detail === PASSWORD_CHANGE_REQUIRED &&
      !window.location.pathname.startsWith(CHANGE_PASSWORD_URL)
    ) {
      window.location.href = `${CHANGE_PASSWORD_URL}?required=1`;
    }
    return Promise.reject(error);
  }
);

export default API;
