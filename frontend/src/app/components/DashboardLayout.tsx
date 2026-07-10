import { Outlet, useNavigate, useLocation } from "react-router";
import {
  LayoutDashboard,
  Upload,
  History,
  Settings,
  User,
  LogOut,
  Package,
  TrendingUp,
} from "lucide-react";
import { useState, useEffect } from "react";
import { TunisieTelecomLogo } from "./TunisieTelecomLogo";

interface UserData {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
}

export function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [user, setUser] = useState<UserData | null>(null);

  useEffect(() => {
    // Get user data from localStorage
    const userData = localStorage.getItem("user");
    if (userData) {
      setUser(JSON.parse(userData));
    }
  }, []);

  const getNavItems = (userRole?: string) => {
    const baseItems = [
      { path: "/app", icon: LayoutDashboard, label: "Dashboard" },
      { path: "/app/history", icon: History, label: "History" },
      { path: "/app/kpis", icon: TrendingUp, label: "KPI Analysis" },
      { path: "/app/settings", icon: Settings, label: "Settings" },
    ];

    // Add Upload and Products for admin and employee
    if (userRole === 'admin' || userRole === 'employee') {
      baseItems.splice(1, 0, { path: "/app/upload", icon: Upload, label: "Upload" });
      baseItems.splice(2, 0, { path: "/app/products", icon: Package, label: "Products" });
    }

    // Add User Management for admin only
    if (userRole === 'admin') {
      baseItems.splice(5, 0, { path: "/app/users", icon: User, label: "User Management" });
    }

    return baseItems;
  };

  const navItems = getNavItems(user?.role);

  const isActive = (path: string) => {
    if (path === "/app") {
      return location.pathname === "/app";
    }
    return location.pathname.startsWith(path);
  };

  const handleNavigate = (path: string) => {
    navigate(path);
  };

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-border flex flex-col">
        <div className="p-6 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-16 h-10">
              <TunisieTelecomLogo />
            </div>
            <div>
              <h2 className="text-sm">KPI Analytics</h2>
              <p className="text-xs text-muted-foreground">Tunisie Telecom</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.path);
            return (
              <button
                key={item.path}
                onClick={() => handleNavigate(item.path)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 ${
                  active
                    ? "bg-gradient-to-r from-red-500/10 via-yellow-500/10 to-blue-500/10 text-blue-600"
                    : "text-muted-foreground hover:bg-gray-100"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border">
          <div className="px-4 py-3 bg-gradient-to-r from-red-50 via-yellow-50 to-blue-50 rounded-lg">
            <p className="text-xs text-muted-foreground mb-1">Need Help?</p>
            <p className="text-sm">Contact Support</p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Navigation */}
        <header className="bg-white border-b border-border px-8 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1>
                {navItems.find((item) => isActive(item.path))?.label || "Dashboard"}
              </h1>
              <p className="text-sm text-muted-foreground">
                Welcome back, manage your KPIs effectively
              </p>
            </div>

            <div className="flex items-center gap-4">

              <div className="relative">
                <button
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="flex items-center gap-3 p-2 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  <div className="w-9 h-9 bg-gradient-to-br from-blue-500 to-green-500 rounded-full flex items-center justify-center">
                    <User className="w-5 h-5 text-white" />
                  </div>
                  <div className="text-left">
                    <p className="text-sm">
                      {user 
                        ? `${user.first_name} ${user.last_name}`
                        : 'User'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : 'Loading...'}
                    </p>
                  </div>
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 mt-2 w-48 bg-white rounded-lg shadow-lg border border-border py-2 z-50">
                    <button
                      onClick={() => {
                        localStorage.removeItem("token");
                        localStorage.removeItem("user");
                        navigate("/");
                      }}
                      className="w-full flex items-center gap-2 px-4 py-2 hover:bg-gray-100 text-left"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Logout</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-auto p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
