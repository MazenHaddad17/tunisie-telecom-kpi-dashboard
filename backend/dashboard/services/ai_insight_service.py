from ..models import AIInsight


def _empty_ai_insight():
    return {
        'ai_insight_available': False,
        'forecast_quantity': None,
        'last_month_sales': None,
        'seasonal_context': '',
        'performance_status': '',
        'recommendation': '',
        'model_name': '',
        'metrics': {},
        'ai_period_start': None,
        'ai_period_end': None,
        'ai_updated_at': None,
    }


def generate_ai_insight(product_group, month=None, realization_rate=None):
    """
    Load the latest imported AI insight for the requested product group.

    The month and realization_rate parameters are intentionally kept for
    compatibility with the existing KPI generation flow, even though the
    imported insight dataset is now attached as forward-looking context per
    product group rather than generated dynamically per KPI request.
    """
    if product_group is None:
        return _empty_ai_insight()

    insight = (
        AIInsight.objects.select_related('product_group')
        .filter(product_group=product_group)
        .order_by('-period_start', '-updated_at', '-id')
        .first()
    )

    if insight is None:
        return _empty_ai_insight()

    metrics = insight.metrics if isinstance(insight.metrics, dict) else {}

    return {
        'ai_insight_available': True,
        'forecast_quantity': insight.forecast_quantity,
        'last_month_sales': insight.last_month_sales,
        'seasonal_context': insight.seasonal_context,
        'performance_status': insight.performance_status,
        'recommendation': insight.recommendation,
        'model_name': insight.model_name,
        'metrics': metrics,
        'ai_period_start': insight.period_start.isoformat() if insight.period_start else None,
        'ai_period_end': insight.period_end.isoformat() if insight.period_end else None,
        'ai_updated_at': insight.updated_at.isoformat() if insight.updated_at else None,
    }
