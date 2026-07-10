import api from './api';

export type DisplayGranularity = 'daily' | 'monthly';
export type PeriodMode = 'month' | 'quarter' | 'year';

export interface DisplaySalesEntry {
  label: string;
  period_start?: string | null;
  period_end?: string | null;
  quantity: number;
}

export interface AIInsight {
  id: number;
  product_group: number;
  product_group_name: string;
  period_start: string | null;
  period_end: string | null;
  forecast_quantity: number | null;
  last_month_sales: number | null;
  seasonal_context: string;
  performance_status: string;
  recommendation: string;
  updated_at: string;
}

export interface KpiBusinessInsight {
  realization_rate: number;
  realization_rate_display: string;
  status: string;
  seasonal_context: string;
  forecast: string;
  recommendation: string;
}

export interface KPISnapshot {
  product_group: number;
  product_group_id?: number;
  product_group_name: string;
  period_start: string;
  period_end: string;
  period_type: PeriodMode;
  total_sales: number;
  monthly_goal_sum: number;
  goal_sum?: number;
  realization_rate: number | string;
  daily_sales: Record<string, number>;
  display_sales: DisplaySalesEntry[];
  display_granularity: DisplayGranularity;
  business_insight?: KpiBusinessInsight;
}

export interface PeriodKPIResponse {
  mode: PeriodMode;
  period_type: PeriodMode;
  year: number;
  month: number | null;
  quarter: string | null;
  period_start: string;
  period_end: string;
  days: string[];
  display_granularity: DisplayGranularity;
  kpi_snapshots: KPISnapshot[];
}

export interface PeriodKPIRequest {
  mode: PeriodMode;
  year: number;
  month?: number;
  quarter?: string;
}

export interface HorizontalKpiRow {
  productGroupId: number;
  productGroup: string;
  periodColumns: Record<string, number>;
  totalSales: number;
  goal: number;
  realizationRate: number;
  status: string;
  seasonalContext: string;
  forecast: string;
  recommendation: string;
}

export async function getPeriodKpi(payload: PeriodKPIRequest) {
  const response = await api.post<PeriodKPIResponse>('period-kpi/', payload);
  return response.data;
}

export async function getAIInsights() {
  const response = await api.get<AIInsight[]>('ai-insights/');
  return response.data;
}

export async function exportKpiReport(params: URLSearchParams) {
  return api.get(`kpi/export/?${params.toString()}`, {
    responseType: 'blob',
  });
}

function normalizeProductGroupName(name?: string | null) {
  return name?.trim().toLowerCase() ?? '';
}

function getSnapshotProductGroupId(snapshot: KPISnapshot) {
  return snapshot.product_group ?? snapshot.product_group_id ?? 0;
}

function compareDescendingDates(left?: string | null, right?: string | null) {
  const leftTime = left ? new Date(left).getTime() : Number.NEGATIVE_INFINITY;
  const rightTime = right ? new Date(right).getTime() : Number.NEGATIVE_INFINITY;

  return rightTime - leftTime;
}

export function findInsightForKpiResult(kpiResult: KPISnapshot, aiInsights: AIInsight[]) {
  const productGroupId = getSnapshotProductGroupId(kpiResult);
  const normalizedGroupName = normalizeProductGroupName(kpiResult.product_group_name);

  const exactIdMatches = aiInsights.filter((insight) => insight.product_group === productGroupId);
  const fallbackMatches =
    exactIdMatches.length > 0
      ? exactIdMatches
      : aiInsights.filter(
          (insight) =>
            normalizeProductGroupName(insight.product_group_name) === normalizedGroupName,
        );

  return [...fallbackMatches].sort((left, right) => {
    const byPeriodStart = compareDescendingDates(left.period_start, right.period_start);
    if (byPeriodStart !== 0) {
      return byPeriodStart;
    }

    const byUpdatedAt = compareDescendingDates(left.updated_at, right.updated_at);
    if (byUpdatedAt !== 0) {
      return byUpdatedAt;
    }

    return right.id - left.id;
  })[0] ?? null;
}

export function getPeriodColumns(kpiResults: KPISnapshot[]) {
  const labels = new Set<string>();

  for (const snapshot of kpiResults) {
    for (const displaySale of snapshot.display_sales) {
      labels.add(displaySale.label);
    }
  }

  return Array.from(labels);
}

export function getRealizationRateNumber(kpiResult: KPISnapshot) {
  const value = kpiResult.realization_rate;

  if (typeof value === 'string') {
    const parsed = Number(value.trim().replace('%', ''));
    if (Number.isNaN(parsed)) {
      return 0;
    }

    return parsed > 0 && parsed <= 1 ? parsed * 100 : parsed;
  }

  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 0;
  }

  return value > 0 && value <= 1 ? value * 100 : value;
}

function getStatusFromRealizationRate(realizationRate: number) {
  if (realizationRate < 60) {
    return 'Low Performance';
  }

  if (realizationRate < 90) {
    return 'Moderate Performance';
  }

  return 'Stable Performance';
}

function parseMonthFromLabel(label?: string | null) {
  if (!label) {
    return null;
  }

  const isoDateMatch = label.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (isoDateMatch) {
    return Number(isoDateMatch[2]);
  }

  const monthNames = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ];
  const firstWord = label.trim().split(/\s+/)[0]?.toLowerCase();
  const index = monthNames.indexOf(firstWord);

  return index >= 0 ? index + 1 : null;
}

function getMonthsFromKpiResult(kpiResult: KPISnapshot) {
  const months = new Set<number>();

  for (const displaySale of kpiResult.display_sales) {
    const periodStartMonth = parseMonthFromLabel(displaySale.period_start);
    if (periodStartMonth) {
      months.add(periodStartMonth);
      continue;
    }

    const labelMonth = parseMonthFromLabel(displaySale.label);
    if (labelMonth) {
      months.add(labelMonth);
    }
  }

  if (months.size > 0) {
    return months;
  }

  const startMonth = parseMonthFromLabel(kpiResult.period_start);
  const endMonth = parseMonthFromLabel(kpiResult.period_end);
  if (!startMonth || !endMonth) {
    return months;
  }

  if (startMonth <= endMonth) {
    for (let month = startMonth; month <= endMonth; month += 1) {
      months.add(month);
    }
  } else {
    for (let month = startMonth; month <= 12; month += 1) {
      months.add(month);
    }
    for (let month = 1; month <= endMonth; month += 1) {
      months.add(month);
    }
  }

  return months;
}

export function getSeasonalContextFromPeriod(kpiResult: KPISnapshot) {
  const months = getMonthsFromKpiResult(kpiResult);

  if ([1, 2, 3].some((month) => months.has(month))) {
    return 'Historically weak period';
  }

  if ([6, 7, 8].some((month) => months.has(month))) {
    return 'Summer low-demand period';
  }

  if ([9, 10].some((month) => months.has(month))) {
    return 'Back-to-school and recovery period';
  }

  if (months.has(12)) {
    return 'High seasonal demand period';
  }

  return 'Regular demand period';
}

export function getKpiForecastText(kpiResult: KPISnapshot, realizationRate: number) {
  if (realizationRate < 60) {
    return 'Low expected sales for next 2 months';
  }

  if (realizationRate < 90) {
    return 'Stable expected sales for next 2 months';
  }

  return 'High expected sales for next 2 months';
}

function getRecommendationFromBusinessInsight(status: string, aiInsight: AIInsight | null) {
  if (status === 'Low Performance') {
    return 'Review commercial actions and consider targeted promotions to support sales performance.';
  }

  if (status === 'Moderate Performance') {
    return 'Monitor sales evolution closely and adjust goals or actions if the trend continues.';
  }

  return (
    aiInsight?.recommendation?.trim() ||
    'Maintain the current strategy and continue monitoring sales evolution.'
  );
}

function formatPercentageText(value: number) {
  return `${value.toFixed(2).replace(/\.?0+$/, '')}%`;
}

export function buildKpiBusinessInsight(
  kpiResult: KPISnapshot,
  aiInsight: AIInsight | null,
): KpiBusinessInsight {
  const realizationRate = getRealizationRateNumber(kpiResult);
  const status = getStatusFromRealizationRate(realizationRate);

  return {
    realization_rate: Number(realizationRate.toFixed(2)),
    realization_rate_display: formatPercentageText(realizationRate),
    status,
    seasonal_context: getSeasonalContextFromPeriod(kpiResult),
    forecast: getKpiForecastText(kpiResult, realizationRate),
    recommendation: getRecommendationFromBusinessInsight(status, aiInsight),
  };
}

export function buildHorizontalKpiRow(
  kpiResult: KPISnapshot,
  aiInsight: AIInsight | null,
  periodColumns: string[],
): HorizontalKpiRow {
  const businessInsight = kpiResult.business_insight ?? buildKpiBusinessInsight(kpiResult, aiInsight);
  const periodValues = Object.fromEntries(periodColumns.map((label) => [label, 0])) as Record<
    string,
    number
  >;

  for (const displaySale of kpiResult.display_sales) {
    periodValues[displaySale.label] = displaySale.quantity;
  }

  return {
    productGroupId: getSnapshotProductGroupId(kpiResult),
    productGroup: kpiResult.product_group_name,
    periodColumns: periodValues,
    totalSales: kpiResult.total_sales,
    goal: kpiResult.monthly_goal_sum ?? kpiResult.goal_sum ?? 0,
    realizationRate: businessInsight.realization_rate,
    status: businessInsight.status,
    seasonalContext: businessInsight.seasonal_context,
    forecast: businessInsight.forecast,
    recommendation: businessInsight.recommendation,
  };
}
