import { useEffect, useState } from 'react';
import { TrendingUp, AlertCircle, Download } from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { NotificationModal } from './NotificationModal';
import {
  buildHorizontalKpiRow,
  exportKpiReport,
  findInsightForKpiResult,
  getAIInsights,
  getPeriodColumns,
  getPeriodKpi,
  type AIInsight,
  type DisplayGranularity,
  type PeriodKPIResponse,
  type PeriodMode,
} from '../lib/kpi';

interface ApiErrorLike {
  message?: string;
  response?: {
    data?: {
      detail?: string;
      error?: string;
      message?: string;
    };
  };
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const QUARTER_LABELS = [
  { value: 'Q1', label: 'Q1' },
  { value: 'Q2', label: 'Q2' },
  { value: 'Q3', label: 'Q3' },
  { value: 'Q4', label: 'Q4' },
];

const NOT_AVAILABLE = 'Not available';

function getRequestErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const apiError = error as ApiErrorLike;

    return (
      apiError.response?.data?.error ||
      apiError.response?.data?.message ||
      apiError.response?.data?.detail ||
      apiError.message ||
      fallback
    );
  }

  return fallback;
}

function getRealizationClass(realizationRate: number) {
  if (realizationRate >= 100) {
    return 'bg-green-100 text-green-700';
  }

  if (realizationRate >= 75) {
    return 'bg-amber-100 text-amber-700';
  }

  return 'bg-red-100 text-red-700';
}

function getStatusClass(status: string) {
  if (status === NOT_AVAILABLE) {
    return 'bg-slate-100 text-slate-700';
  }

  const normalizedStatus = status.toLowerCase();

  if (
    normalizedStatus.includes('strong') ||
    normalizedStatus.includes('stable') ||
    normalizedStatus.includes('meeting')
  ) {
    return 'bg-green-100 text-green-700';
  }

  if (
    normalizedStatus.includes('slight') ||
    normalizedStatus.includes('monitor') ||
    normalizedStatus.includes('watch')
  ) {
    return 'bg-amber-100 text-amber-700';
  }

  if (
    normalizedStatus.includes('under') ||
    normalizedStatus.includes('risk') ||
    normalizedStatus.includes('below') ||
    normalizedStatus.includes('low')
  ) {
    return 'bg-red-100 text-red-700';
  }

  if (normalizedStatus.includes('moderate')) {
    return 'bg-amber-100 text-amber-700';
  }

  return 'bg-slate-100 text-slate-700';
}

function formatModeLabel(mode: PeriodMode) {
  return `${mode.charAt(0).toUpperCase()}${mode.slice(1)}`;
}

function formatNumericValue(
  value: number | null | undefined,
  options: Intl.NumberFormatOptions = {},
) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return NOT_AVAILABLE;
  }

  return new Intl.NumberFormat(undefined, options).format(value);
}

function formatRealizationRate(value: number) {
  return `${formatNumericValue(value, { maximumFractionDigits: 2 })}%`;
}

function formatPeriodHeader(label: string, granularity: DisplayGranularity) {
  if (granularity !== 'daily') {
    return label;
  }

  const parsedDate = new Date(`${label}T00:00:00`);
  if (Number.isNaN(parsedDate.getTime())) {
    return label;
  }

  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: 'short',
  }).format(parsedDate);
}

export function KPI() {
  const [mode, setMode] = useState<PeriodMode>('month');
  const [month, setMonth] = useState(1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [quarter, setQuarter] = useState('Q1');
  const [kpiData, setKpiData] = useState<PeriodKPIResponse | null>(null);
  const [aiInsights, setAiInsights] = useState<AIInsight[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [aiInsightsWarning, setAiInsightsWarning] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    isOpen: boolean;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  }>({ isOpen: false, type: 'info', title: '', message: '' });

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 7 }, (_, index) => currentYear - 3 + index).filter(
    (candidateYear) => candidateYear >= 2000,
  );

  useEffect(() => {
    const today = new Date();
    const currentMonth = today.getMonth() + 1;
    const currentYearValue = today.getFullYear();
    const currentQuarter = `Q${Math.floor((currentMonth - 1) / 3) + 1}`;

    if (mode === 'month') {
      setMonth(currentMonth);
      setYear(currentYearValue);
      return;
    }

    if (mode === 'quarter') {
      setQuarter(currentQuarter);
      setYear(currentYearValue);
      return;
    }

    setYear(currentYearValue);
  }, [mode]);

  const periodColumns = kpiData ? getPeriodColumns(kpiData.kpi_snapshots) : [];
  const horizontalRows = kpiData
    ? kpiData.kpi_snapshots.map((snapshot) =>
        buildHorizontalKpiRow(
          snapshot,
          findInsightForKpiResult(snapshot, aiInsights),
          periodColumns,
        ),
      )
    : [];

  const fetchKPIData = async () => {
    setLoading(true);
    setAiInsightsWarning(null);

    try {
      const payload: {
        mode: PeriodMode;
        year: number;
        month?: number;
        quarter?: string;
      } = { mode, year };

      if (mode === 'month') {
        payload.month = month;
      } else if (mode === 'quarter') {
        payload.quarter = quarter;
      }

      const [kpiResult, aiResult] = await Promise.allSettled([
        getPeriodKpi(payload),
        getAIInsights(),
      ]);

      if (kpiResult.status === 'rejected') {
        throw kpiResult.reason;
      }

      setKpiData(kpiResult.value);

      if (aiResult.status === 'fulfilled') {
        setAiInsights(aiResult.value);
      } else {
        setAiInsights([]);
        setAiInsightsWarning(
          'AI insight data could not be loaded. KPI results are still available without predictive context.',
        );
      }
    } catch (requestError) {
      setKpiData(null);
      setAiInsights([]);
      setAiInsightsWarning(null);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'KPI Generation Failed',
        message: getRequestErrorMessage(
          requestError,
          'Error loading KPI data. Please try again.',
        ),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleExportKPI = async () => {
    if (!kpiData) {
      return;
    }

    setExporting(true);

    try {
      const params = new URLSearchParams({
        mode,
        year: year.toString(),
      });

      if (mode === 'month') {
        params.append('month', month.toString());
      } else if (mode === 'quarter') {
        params.append('quarter', quarter);
      }

      const response = await exportKpiReport(params);
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');

      link.href = url;
      link.setAttribute(
        'download',
        `KPI_Report_${mode}_${kpiData.period_start}_to_${kpiData.period_end}.xlsx`,
      );
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (requestError) {
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Export Failed',
        message: getRequestErrorMessage(
          requestError,
          'Error exporting KPI data. Please try again.',
        ),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">KPI Analysis</h1>
        <p className="text-muted-foreground">
          Analyze sales performance by month, quarter, or year.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Select Period</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <Label htmlFor="mode">Analysis Mode</Label>
              <Select
                value={mode}
                onValueChange={(value) => setMode(value as PeriodMode)}
              >
                <SelectTrigger id="mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">Month</SelectItem>
                  <SelectItem value="quarter">Quarter</SelectItem>
                  <SelectItem value="year">Year</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {mode === 'month' && (
              <>
                <div>
                  <Label htmlFor="month">Month</Label>
                  <Select
                    value={month.toString()}
                    onValueChange={(value) => setMonth(Number.parseInt(value, 10))}
                  >
                    <SelectTrigger id="month">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTH_NAMES.map((name, index) => (
                        <SelectItem key={name} value={(index + 1).toString()}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="month-year">Year</Label>
                  <Select
                    value={year.toString()}
                    onValueChange={(value) => setYear(Number.parseInt(value, 10))}
                  >
                    <SelectTrigger id="month-year">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((candidateYear) => (
                        <SelectItem key={candidateYear} value={candidateYear.toString()}>
                          {candidateYear}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {mode === 'quarter' && (
              <>
                <div>
                  <Label htmlFor="quarter">Quarter</Label>
                  <Select value={quarter} onValueChange={setQuarter}>
                    <SelectTrigger id="quarter">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {QUARTER_LABELS.map((quarterOption) => (
                        <SelectItem key={quarterOption.value} value={quarterOption.value}>
                          {quarterOption.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="quarter-year">Year</Label>
                  <Select
                    value={year.toString()}
                    onValueChange={(value) => setYear(Number.parseInt(value, 10))}
                  >
                    <SelectTrigger id="quarter-year">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((candidateYear) => (
                        <SelectItem key={candidateYear} value={candidateYear.toString()}>
                          {candidateYear}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {mode === 'year' && (
              <div>
                <Label htmlFor="year">Year</Label>
                <Select
                  value={year.toString()}
                  onValueChange={(value) => setYear(Number.parseInt(value, 10))}
                >
                  <SelectTrigger id="year">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearOptions.map((candidateYear) => (
                      <SelectItem key={candidateYear} value={candidateYear.toString()}>
                        {candidateYear}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <Button onClick={fetchKPIData} disabled={loading}>
            {loading ? 'Generating report...' : 'Generate KPI Report'}
          </Button>
        </CardContent>
      </Card>

      {kpiData && (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  KPI Results ({kpiData.period_start} to {kpiData.period_end}) -{' '}
                  {formatModeLabel(kpiData.period_type)} Mode
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  {kpiData.display_granularity === 'daily'
                    ? 'Daily sales are displayed horizontally for the selected month.'
                    : 'Sales are aggregated by month for the selected period.'}
                </p>
              </div>
              <Button
                onClick={handleExportKPI}
                disabled={exporting}
                variant="outline"
                size="sm"
                className="gap-2"
              >
                <Download className="h-4 w-4" />
                {exporting ? 'Exporting...' : 'Download Excel'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {aiInsightsWarning && (
              <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" />
                <p className="text-sm text-amber-800">{aiInsightsWarning}</p>
              </div>
            )}

            {kpiData.kpi_snapshots.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No product groups with sales data in the selected period.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border/70">
                <table className="min-w-max border-collapse text-sm">
                  <thead className="bg-muted/40">
                    <tr className="border-b border-border/70">
                      <th className="sticky left-0 z-20 min-w-[200px] border-r border-border/70 bg-card px-4 py-3 text-left font-semibold">
                        Product Group
                      </th>
                      {periodColumns.map((columnLabel) => (
                        <th
                          key={columnLabel}
                          title={columnLabel}
                          className="min-w-[110px] px-3 py-3 text-center font-semibold whitespace-nowrap"
                        >
                          {formatPeriodHeader(columnLabel, kpiData.display_granularity)}
                        </th>
                      ))}
                      <th className="min-w-[120px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                        Total Sales
                      </th>
                      <th className="min-w-[110px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                        Goal
                      </th>
                      <th className="min-w-[140px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                        Realization Rate
                      </th>
                      <th className="min-w-[160px] px-3 py-3 text-center font-semibold whitespace-nowrap">
                        Status
                      </th>
                      <th className="min-w-[280px] px-3 py-3 text-left font-semibold whitespace-nowrap">
                        Seasonal Context
                      </th>
                      <th className="min-w-[210px] px-3 py-3 text-left font-semibold whitespace-nowrap">
                        Forecast
                      </th>
                      <th className="min-w-[320px] px-3 py-3 text-left font-semibold whitespace-nowrap">
                        Recommendation
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {horizontalRows.map((row) => (
                      <tr
                        key={row.productGroupId}
                        className="group border-b border-border/60 align-top hover:bg-muted/20"
                      >
                        <td className="sticky left-0 z-10 border-r border-border/70 bg-background px-4 py-3 font-medium group-hover:bg-muted/20">
                          {row.productGroup}
                        </td>
                        {periodColumns.map((columnLabel) => (
                          <td
                            key={`${row.productGroupId}-${columnLabel}`}
                            className="px-3 py-3 text-center tabular-nums"
                          >
                            {formatNumericValue(row.periodColumns[columnLabel], {
                              maximumFractionDigits: 0,
                            })}
                          </td>
                        ))}
                        <td className="px-3 py-3 text-center font-medium tabular-nums">
                          {formatNumericValue(row.totalSales, { maximumFractionDigits: 0 })}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          {formatNumericValue(row.goal, { maximumFractionDigits: 0 })}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${getRealizationClass(
                              row.realizationRate,
                            )}`}
                          >
                            {formatRealizationRate(row.realizationRate)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${getStatusClass(
                              row.status,
                            )}`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-left">
                          <div className="max-w-[340px] whitespace-normal text-sm leading-5">
                            {row.seasonalContext}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-left">
                          <div className="max-w-[260px] whitespace-normal text-sm leading-5">
                            {row.forecast}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-left">
                          <div className="max-w-[340px] whitespace-normal text-sm leading-5">
                            {row.recommendation}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification((current) => ({ ...current, isOpen: false }))}
      />
    </div>
  );
}
