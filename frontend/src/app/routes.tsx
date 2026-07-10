import { createBrowserRouter } from "react-router";
import { Login } from "./components/Login";
import { ForgotPassword } from "./components/ForgotPassword";
import { DashboardLayout } from "./components/DashboardLayout";
import { Dashboard } from "./components/Dashboard";
import { Upload } from "./components/Upload";
import { History } from "./components/History";
import { Settings } from "./components/Settings";
import { KPI } from "./components/KPI";
import { Products } from "./components/Products";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { UserManagement } from "./components/UserManagement";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Login,
  },
  {
    path: "/forgot-password",
    Component: ForgotPassword,
  },
  {
    path: "/app",
    Component: DashboardLayout,
    children: [
      { 
        index: true, 
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee', 'viewer']}>
            <Dashboard />
          </ProtectedRoute>
        )
      },
      {
        path: "upload",
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee']}>
            <Upload />
          </ProtectedRoute>
        )
      },
      {
        path: "history",
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee', 'viewer']}>
            <History />
          </ProtectedRoute>
        )
      },
      {
        path: "kpis",
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee', 'viewer']}>
            <KPI />
          </ProtectedRoute>
        )
      },
      {
        path: "products",
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee']}>
            <Products />
          </ProtectedRoute>
        )
      },
      {
        path: "settings",
        element: (
          <ProtectedRoute allowedRoles={['admin', 'employee', 'viewer']}>
            <Settings />
          </ProtectedRoute>
        )
      },
      {
        path: "users",
        element: (
          <ProtectedRoute allowedRoles={['admin']}>
            <UserManagement />
          </ProtectedRoute>
        )
      },
    ],
  },
  {
    path: "*",
    Component: () => (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-4">404</h1>
          <p className="text-muted-foreground">Page not found</p>
        </div>
      </div>
    ),
  },
]);
