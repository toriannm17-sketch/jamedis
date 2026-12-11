import axios from 'axios';

// Where the backend lives. In development this is your local API; when you deploy, set VITE_API_URL
// (in frontend/.env or your host's settings) to the deployed API address, e.g. https://jamedis-api.onrender.com
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export const IS_DEMO = import.meta.env.VITE_DEMO === 'true';

export const STAFF_KEY = 'jamedis_session';
export const PATIENT_KEY = 'jamedis_patient_session';

export const readSession = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
export const writeSession = (key, value) => localStorage.setItem(key, JSON.stringify(value));
export const clearSession = (key) => localStorage.removeItem(key);

// After a password change the server issues a fresh token; keep the rest of the session as it is.
export const replaceStaffToken = (token) => {
  const s = readSession(STAFF_KEY);
  if (s) writeSession(STAFF_KEY, { ...s, token });
};

const api = axios.create({ baseURL: API_URL, headers: { 'Content-Type': 'application/json' }, timeout: 20000 });

// Every request carries the signed token. Patient-portal calls use the patient token, all others the staff token.
// (The server decides who you are from the token. The browser never sends a user id.)
api.interceptors.request.use((config) => {
  const key = (config.url || '').startsWith('/api/portal') ? PATIENT_KEY : STAFF_KEY;
  const session = readSession(key);
  if (session?.token) config.headers.Authorization = `Bearer ${session.token}`;
  config.metadata = { key, hadToken: Boolean(session?.token) };
  return config;
});

// If the server says the token is no longer valid (expired, user deactivated), sign out cleanly.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const meta = err.config?.metadata;
    if (err.response?.status === 401 && meta?.hadToken) {
      clearSession(meta.key);
      window.location.assign(meta.key === PATIENT_KEY ? '/portal/login' : '/login');
    }
    return Promise.reject(err);
  }
);

export const getErrorMessage = (err, fallback = 'Something went wrong. Please try again.') =>
  err?.response?.data?.message ||
  (err?.code === 'ERR_NETWORK' ? `Cannot reach the server at ${API_URL}. Check that the backend is running.` : fallback);

export default api;
