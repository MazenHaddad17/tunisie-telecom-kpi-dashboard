import { Navigate } from 'react-router';
import { ReactNode } from 'react';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles: string[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const token = localStorage.getItem('token');
  const userData = localStorage.getItem('user');

  if (!token || !userData) {
    console.warn('ProtectedRoute: No token or user data found, redirecting to login');
    return <Navigate to="/" replace />;
  }

  try {
    const user = JSON.parse(userData);

    if (!user.role || !allowedRoles.includes(user.role)) {
      console.warn(`ProtectedRoute: User role "${user.role}" not in allowed roles:`, allowedRoles);
      return <Navigate to="/app" replace />;
    }

    // Successfully authenticated and authorized
    return <>{children}</>;
  } catch (error) {
    console.error('ProtectedRoute: Error parsing user data:', error);
    return <Navigate to="/" replace />;
  }
}