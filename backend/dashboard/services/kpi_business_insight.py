from datetime import datetime


LOW_PERFORMANCE_RECOMMENDATION = (
    'Review commercial actions and consider targeted promotions to support sales performance.'
)
MODERATE_PERFORMANCE_RECOMMENDATION = (
    'Monitor sales evolution closely and adjust goals or actions if the trend continues.'
)
STABLE_PERFORMANCE_RECOMMENDATION = (
    'Maintain the current strategy and continue monitoring sales evolution.'
)


def get_realization_rate_number(kpi_result):
    value = kpi_result.get('realization_rate', 0)

    if isinstance(value, str):
        value = value.strip().replace('%', '')

    try:
        rate = float(value)
    except (TypeError, ValueError):
        return 0

    if 0 < rate <= 1:
        return rate * 100

    return rate


def format_percentage_text(value):
    rate = get_realization_rate_number({'realization_rate': value})
    percentage = f'{rate:.2f}'.rstrip('0').rstrip('.')
    return f'{percentage}%'


def get_status_from_realization_rate(realization_rate):
    if realization_rate < 60:
        return 'Low Performance'

    if realization_rate < 90:
        return 'Moderate Performance'

    return 'Stable Performance'


def _parse_month_from_label(label):
    if not label:
        return None

    for date_format in ('%Y-%m-%d', '%B %Y', '%b %Y'):
        try:
            return datetime.strptime(label, date_format).month
        except ValueError:
            continue

    return None


def _iter_months_between(start_date, end_date):
    year = start_date.year
    month = start_date.month

    while (year, month) <= (end_date.year, end_date.month):
        yield month
        month += 1
        if month > 12:
            month = 1
            year += 1


def get_period_months(kpi_result):
    months = set()

    for item in kpi_result.get('display_sales', []):
        period_start = item.get('period_start')
        label = item.get('label')

        if period_start:
            try:
                months.add(datetime.strptime(period_start, '%Y-%m-%d').month)
                continue
            except ValueError:
                pass

        parsed_month = _parse_month_from_label(label)
        if parsed_month is not None:
            months.add(parsed_month)

    if months:
        return months

    period_start = kpi_result.get('period_start')
    period_end = kpi_result.get('period_end')
    if not period_start or not period_end:
        return months

    try:
        start_date = datetime.strptime(period_start, '%Y-%m-%d').date()
        end_date = datetime.strptime(period_end, '%Y-%m-%d').date()
    except ValueError:
        return months

    return set(_iter_months_between(start_date, end_date))


def get_seasonal_context_from_period(kpi_result):
    months = get_period_months(kpi_result)

    if months & {1, 2, 3}:
        return 'Historically weak period'

    if months & {6, 7, 8}:
        return 'Summer low-demand period'

    if months & {9, 10}:
        return 'Back-to-school and recovery period'

    if 12 in months:
        return 'High seasonal demand period'

    return 'Regular demand period'


def get_kpi_forecast_text(kpi_result, realization_rate):
    if realization_rate < 60:
        return 'Low expected sales for next 2 months'

    if realization_rate < 90:
        return 'Stable expected sales for next 2 months'

    return 'High expected sales for next 2 months'


def _get_text(value):
    if value is None:
        return ''

    return str(value).strip()


def get_recommendation_from_business_insight(status, ai_insight=None):
    if status == 'Low Performance':
        return LOW_PERFORMANCE_RECOMMENDATION

    if status == 'Moderate Performance':
        return MODERATE_PERFORMANCE_RECOMMENDATION

    ai_recommendation = _get_text((ai_insight or {}).get('recommendation'))
    return ai_recommendation or STABLE_PERFORMANCE_RECOMMENDATION


def build_kpi_business_insight(kpi_result, ai_insight=None):
    realization_rate = get_realization_rate_number(kpi_result)
    status = get_status_from_realization_rate(realization_rate)

    return {
        'realization_rate': round(realization_rate, 2),
        'realization_rate_display': format_percentage_text(realization_rate),
        'status': status,
        'seasonal_context': get_seasonal_context_from_period(kpi_result),
        'forecast': get_kpi_forecast_text(kpi_result, realization_rate),
        'recommendation': get_recommendation_from_business_insight(status, ai_insight),
    }
