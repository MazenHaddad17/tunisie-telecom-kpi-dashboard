import axios, { AxiosInstance, AxiosError } from 'axios';

// Determine the base URL based on the environment
const getBaseURL = (): string => {
  // Development environment
  if (import.meta.env.DEV) {
    const getBaseURL = (): string => {
      return import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/';
    };
  }
  // Production environment - adjust based on your deployment
  return '/api/';
};

// Create axios instance
const api: AxiosInstance = axios.create({
  baseURL: getBaseURL(),
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add request interceptor to attach JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

// Add response interceptor to handle token expiration
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    // Handle 401 Unauthorized (token expired)
    if (error.response?.status === 401) {
      // Clear stored credentials
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // Redirect to login
      window.location.href = '/';
    }
    return Promise.reject(error);
  }
);

export default api;
