import axios, { AxiosError, AxiosInstance } from 'axios';

const getBaseURL = (): string => {
  return import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/';
};

// Create axios instance
const api: AxiosInstance = axios.create({
  baseURL: getBaseURL(),
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const requestUrl = config.url ?? '';
    const publicAuthRoutes = ['login/', 'forgot-password/', 'debug/check-user/'];
    const isPublicAuthRoute = publicAuthRoutes.some((route) =>
      requestUrl.includes(route),
    );

    if (isPublicAuthRoute) {
      delete config.headers.Authorization;
      return config;
    }

    const token = localStorage.getItem('token');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  },
);

// Response interceptor to handle token expiry
api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error: AxiosError) => {
    const requestUrl = error.config?.url ?? '';
    const isLoginRequest = requestUrl.includes('login/');

    if (error.response?.status === 401 && !isLoginRequest) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/';
    }

    return Promise.reject(error);
  },
);

export default api;