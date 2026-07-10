import { useEffect, useState } from 'react';
import { FileText, Layers, Package, Users, type LucideIcon } from "lucide-react";
import api from '../lib/api';
import { LatestUploadedFiles } from './LatestUploadedFiles';

interface LastMonthGroupSale {
  product_group_id: number;
  product_group_name: string;
  month: number;
  year: number;
  total_sales: number;
}

interface LatestUser {
  id: number;
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  role: string;
  date_joined: string | null;
}

interface AIInsightSummary {
  id: number;
  product_group_name: string;
  forecast_quantity: number | null;
  last_month_sales: number | null;
  performance_status: string;
  recommendation: string;
}

interface DashboardStats {
  role: string;
  total_users?: number;
  total_files: number;
  total_products: number;
  total_product_groups: number;
  last_month_group_sales?: LastMonthGroupSale[];
  latest_users?: LatestUser[];
}

interface DashboardMetric {
  title: string;
  value: string;
  color: string;
  icon: LucideIcon;
}

const formatMonthYear = (year: number, month: number) => {
  const date = new Date(year, month - 1, 1);

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
  }).format(date);
};

const formatDate = (value: string | null) => {
  if (!value) {
    return 'Unknown';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
};

const getForecastText = (forecast: number | null, lastMonthSales: number | null) => {
  if (typeof forecast !== 'number' || typeof lastMonthSales !== 'number') {
    return 'Forecast not available';
  }

  if (forecast < lastMonthSales * 0.9) {
    return 'Low expected sales for next 2 months';
  }

  if (forecast > lastMonthSales * 1.1) {
    return 'High expected sales for next 2 months';
  }

  return 'Stable expected sales for next 2 months';
};

const getDisplayName = (user: LatestUser) => {
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return fullName || user.username || user.email;
};

const getRoleClass = (role: string) => {
  if (role === 'admin') {
    return 'bg-purple-100 text-purple-700';
  }

  if (role === 'employee') {
    return 'bg-blue-100 text-blue-700';
  }

  return 'bg-slate-100 text-slate-700';
};

const getStatusClass = (status: string) => {
  const normalizedStatus = status.toLowerCase();

  if (normalizedStatus.includes('low')) {
    return 'bg-red-100 text-red-700';
  }

  if (normalizedStatus.includes('moderate')) {
    return 'bg-amber-100 text-amber-700';
  }

  return 'bg-green-100 text-green-700';
};

const previewText = (value: string) => {
  if (!value) {
    return 'No recommendation available.';
  }

  return value.length > 120 ? `${value.slice(0, 120)}...` : value;
};

export function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [aiInsights, setAiInsights] = useState<AIInsightSummary[]>([]);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);

      const [statsResult, aiInsightsResult] = await Promise.allSettled([
        api.get<DashboardStats>('dashboard/stats/'),
        api.get<AIInsightSummary[]>('ai-insights/'),
      ]);

      if (statsResult.status === 'rejected') {
        throw statsResult.reason;
      }

      setDashboardStats(statsResult.value.data);

      if (aiInsightsResult.status === 'fulfilled') {
        setAiInsights(aiInsightsResult.value.data);
      } else {
        console.error('Failed to fetch AI insights:', aiInsightsResult.reason);
        setAiInsights([]);
      }
    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
      setDashboardStats(null);
      setAiInsights([]);
    } finally {
      setLoading(false);
    }
  };

  const getKpiData = (): DashboardMetric[] => {
    if (!dashboardStats) {
      return [
        {
          title: "Total Files",
          value: "0",
          color: "from-blue-500 to-blue-600",
          icon: FileText,
        },
        {
          title: "Products",
          value: "0",
          color: "from-green-500 to-green-600",
          icon: Package,
        },
        {
          title: "Product Groups",
          value: "0",
          color: "from-amber-500 to-orange-500",
          icon: Layers,
        },
      ];
    }

    const metrics: DashboardMetric[] = [
      {
        title: "Total Files",
        value: dashboardStats.total_files.toString(),
        color: "from-blue-500 to-blue-600",
        icon: FileText,
      },
      {
        title: "Products",
        value: dashboardStats.total_products.toString(),
        color: "from-green-500 to-green-600",
        icon: Package,
      },
      {
        title: "Product Groups",
        value: dashboardStats.total_product_groups.toString(),
        color: "from-amber-500 to-orange-500",
        icon: Layers,
      },
    ];

    if (dashboardStats.role === 'admin' && dashboardStats.total_users !== undefined) {
      metrics.unshift({
        title: "Total Users",
        value: dashboardStats.total_users.toString(),
        color: "from-purple-500 to-purple-600",
        icon: Users,
      });
    }

    return metrics;
  };

  const lastMonthGroupSales = dashboardStats?.last_month_group_sales ?? [];
  const latestUsers = dashboardStats?.latest_users ?? [];
  const isAdmin = dashboardStats?.role === 'admin';
  const widgetsGridClass = isAdmin
    ? "grid grid-cols-1 gap-6 xl:grid-cols-3"
    : "grid grid-cols-1 gap-6 lg:grid-cols-2";

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {loading ? (
          Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="bg-white rounded-xl shadow-sm border border-border p-6 animate-pulse"
            >
              <div className="flex items-start justify-between mb-4">
                <div className="w-12 h-12 bg-gray-200 rounded-lg"></div>
              </div>
              <div className="h-4 bg-gray-200 rounded mb-2"></div>
              <div className="h-8 bg-gray-200 rounded"></div>
            </div>
          ))
        ) : (
          getKpiData().map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.title}
                className="bg-white rounded-xl shadow-sm border border-border p-6 hover:shadow-md transition-shadow"
              >
                <div className="flex items-start justify-between mb-4">
                  <div
                    className={`w-12 h-12 bg-gradient-to-br ${kpi.color} rounded-lg flex items-center justify-center`}
                  >
                    <Icon className="w-6 h-6 text-white" />
                  </div>
                </div>
                <h3 className="text-muted-foreground mb-1">{kpi.title}</h3>
                <p className="text-3xl">{kpi.value}</p>
              </div>
            );
          })
        )}
      </div>

      <div className={widgetsGridClass}>
        <div className="bg-white rounded-xl shadow-sm border border-border p-6">
          <div className="mb-4">
            <h3>Last Month Sales by Product Group</h3>
            <p className="text-sm text-muted-foreground">
              Totals are based on the latest available sales month.
            </p>
          </div>

          {loading ? (
            <p className="py-8 text-center text-muted-foreground">Loading sales data...</p>
          ) : lastMonthGroupSales.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No sales data available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    <th className="py-3 pr-4 text-left text-muted-foreground">Product Group</th>
                    <th className="py-3 pr-4 text-left text-muted-foreground">Month</th>
                    <th className="py-3 text-right text-muted-foreground">Total Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {lastMonthGroupSales.map((item) => (
                    <tr key={item.product_group_id} className="border-b border-border last:border-0">
                      <td className="py-3 pr-4">{item.product_group_name}</td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {formatMonthYear(item.year, item.month)}
                      </td>
                      <td className="py-3 text-right">{item.total_sales.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {isAdmin && (
          <div className="bg-white rounded-xl shadow-sm border border-border p-6">
            <div className="mb-4">
              <h3>Latest Users</h3>
              <p className="text-sm text-muted-foreground">Last 5 created accounts.</p>
            </div>

            {loading ? (
              <p className="py-8 text-center text-muted-foreground">Loading users...</p>
            ) : latestUsers.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No users available.</p>
            ) : (
              <div className="space-y-3">
                {latestUsers.map((user) => (
                  <div key={user.id} className="rounded-lg border border-border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{getDisplayName(user)}</p>
                        <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-xs ${getRoleClass(user.role)}`}>
                        {user.role}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Created {formatDate(user.date_joined)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-border p-6">
          <div className="mb-4">
            <h3>AI Insights Summary</h3>
            <p className="text-sm text-muted-foreground">Forecast context by product group.</p>
          </div>

          {loading ? (
            <p className="py-8 text-center text-muted-foreground">Loading AI insights...</p>
          ) : aiInsights.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No AI insights available.</p>
          ) : (
            <div className="space-y-3">
              {aiInsights.slice(0, 5).map((insight) => (
                <div key={insight.id} className="rounded-lg border border-border p-3">
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <p className="font-medium">{insight.product_group_name}</p>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs ${getStatusClass(
                        insight.performance_status,
                      )}`}
                    >
                      {insight.performance_status || 'No status'}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {getForecastText(insight.forecast_quantity, insight.last_month_sales)}
                  </p>
                  <p className="mt-2 text-sm">{previewText(insight.recommendation)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <LatestUploadedFiles />
    </div>
  );
}
