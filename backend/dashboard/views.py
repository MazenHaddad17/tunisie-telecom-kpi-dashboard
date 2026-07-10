from collections import defaultdict
from datetime import datetime, timedelta
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated, AllowAny
from .models import User, ExcelUpload, Product, ProductGroup, Sale, KPISnapshot, MonthlyGoal
from .permissions import IsAdmin, IsEmployee, IsViewer
from .services.ai_insight_service import generate_ai_insight
from .services.kpi_business_insight import build_kpi_business_insight
from rest_framework_simplejwt.tokens import RefreshToken
from django.core.files.base import ContentFile
from .utils import generate_secure_password, send_welcome_email, send_password_reset_email
from django.db import transaction
from django.db.models import IntegerField, Max, Q, Sum, Value
from django.db.models.functions import Coalesce
from io import BytesIO
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated

from .models import AIInsight


def serialize_ai_metrics(metrics):
    if not isinstance(metrics, dict):
        return {}

    serialized_metrics = {}
    for key, value in metrics.items():
        if value is None or isinstance(value, (bool, int, float, str)):
            serialized_metrics[key] = value
            continue

        try:
            serialized_metrics[key] = float(value)
        except (TypeError, ValueError):
            serialized_metrics[key] = str(value)

    return serialized_metrics


class AIInsightListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        insights = AIInsight.objects.select_related("product_group").all()

        product_group = request.query_params.get("product_group")
        period_start = request.query_params.get("period_start")
        period_end = request.query_params.get("period_end")

        if product_group:
            insights = insights.filter(product_group_id=product_group)

        if period_start:
            insights = insights.filter(period_start=period_start)

        if period_end:
            insights = insights.filter(period_end=period_end)

        insights = insights.order_by("product_group__name", "-period_start")

        data = []

        for insight in insights:
            data.append({
                "id": insight.id,
                "product_group": insight.product_group.id,
                "product_group_name": insight.product_group.name,
                "period_start": insight.period_start.isoformat() if insight.period_start else None,
                "period_end": insight.period_end.isoformat() if insight.period_end else None,
                "forecast_quantity": insight.forecast_quantity,
                "last_month_sales": insight.last_month_sales,
                "seasonal_context": insight.seasonal_context,
                "performance_status": insight.performance_status,
                "recommendation": insight.recommendation,
                "model_name": insight.model_name,
                "metrics": serialize_ai_metrics(insight.metrics),
                "updated_at": insight.updated_at.isoformat() if insight.updated_at else None,
            })

        return Response(data)


def format_file_size(file_size):
    try:
        size = int(file_size or 0)
    except (TypeError, ValueError):
        size = 0

    if size <= 0:
        return "0 B"

    units = ["B", "KB", "MB", "GB"]
    display_size = float(size)
    unit_index = 0

    while display_size >= 1024 and unit_index < len(units) - 1:
        display_size /= 1024
        unit_index += 1

    if unit_index == 0:
        return f"{int(display_size)} {units[unit_index]}"

    return f"{display_size:.1f} {units[unit_index]}"


def get_upload_file_size(upload):
    stored_file_size = getattr(upload, 'file_size', 0) or 0
    if stored_file_size > 0:
        return int(stored_file_size)

    try:
        if upload.file and upload.file.size:
            return int(upload.file.size)
    except Exception:
        pass

    return 0


def get_last_month_group_sales(user):
    base_sales = Sale.objects.all()
    if user.role == 'employee':
        base_sales = base_sales.filter(excel_upload__user=user)

    latest_sale_date = base_sales.aggregate(latest_sale_date=Max('sale_date'))['latest_sale_date']
    if latest_sale_date is None:
        return []

    year = latest_sale_date.year
    month = latest_sale_date.month

    sales_filter = Q(
        products__sale__sale_date__year=year,
        products__sale__sale_date__month=month,
    )

    if user.role == 'employee':
        sales_filter &= Q(products__sale__excel_upload__user=user)
        employee_group_ids = base_sales.values_list('product__groups', flat=True).distinct()
        product_groups = ProductGroup.objects.filter(id__in=employee_group_ids)
    else:
        product_groups = ProductGroup.objects.all()

    product_groups = product_groups.annotate(
        total_sales=Coalesce(
            Sum('products__sale__quantity', filter=sales_filter),
            Value(0),
            output_field=IntegerField(),
        )
    ).order_by('name', 'id')

    return [
        {
            'product_group_id': group.id,
            'product_group_name': group.name,
            'month': month,
            'year': year,
            'total_sales': int(group.total_sales or 0),
        }
        for group in product_groups
    ]


def get_latest_users(limit=5):
    users = User.objects.order_by('-date_joined', '-id')[:limit]

    return [
        {
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'role': user.role,
            'date_joined': user.date_joined.isoformat() if user.date_joined else None,
        }
        for user in users
    ]


def parse_period(period_text):
    """
    Parse period string in format "DD/MM/YYYY - DD/MM/YYYY"
    Returns (period_start, period_end) as date objects, or (None, None) if invalid
    """
    try:
        # Expected format: "01/03/2026 - 03/03/2026"
        if ' - ' not in period_text:
            return None, None
        
        start_str, end_str = period_text.split(' - ', 1)
        start_str = start_str.strip()
        end_str = end_str.strip()
        
        period_start = datetime.strptime(start_str, '%d/%m/%Y').date()
        period_end = datetime.strptime(end_str, '%d/%m/%Y').date()
        
        return period_start, period_end
    except (ValueError, TypeError):
        return None, None


def is_date_column(column_name):
    """
    Check if a column name represents a valid date in DD/MM/YYYY format
    """
    try:
        datetime.strptime(column_name, '%d/%m/%Y')
        return True
    except (ValueError, TypeError):
        return False


def _process_excel_file_upload(excel_file, user):
    file_name = excel_file.name

    if not file_name.endswith(('.xlsx', '.xls')):
        return {
            'file_name': file_name,
            'status': 'FAILED',
            'error': 'Only Excel files (.xlsx, .xls) are allowed',
        }

    try:
        uploaded_file_size = getattr(excel_file, 'size', 0) or 0
        file_content = excel_file.read()
        file_size = int(uploaded_file_size or len(file_content) or 0)
        import pandas as pd

        df = pd.read_excel(BytesIO(file_content), header=None)
        if df.empty or df.shape[0] < 1:
            return {
                'file_name': file_name,
                'status': 'FAILED',
                'error': 'Excel file is empty or invalid',
            }

        period_text = str(df.iloc[0, 0]).strip()
        period_start, period_end = parse_period(period_text)

        if not period_start or not period_end:
            return {
                'file_name': file_name,
                'status': 'FAILED',
                'error': 'Invalid period format in first row. Expected format: "DD/MM/YYYY - DD/MM/YYYY"',
            }

        duplicate_upload = ExcelUpload.objects.filter(
            user=user,
            file_name=file_name,
            period_start=period_start,
            period_end=period_end,
        ).first()

        if duplicate_upload:
            if not duplicate_upload.file_size and file_size:
                duplicate_upload.file_size = file_size
                duplicate_upload.save(update_fields=['file_size'])

            return {
                'file_name': file_name,
                'status': 'SKIPPED',
                'upload_id': duplicate_upload.id,
                'period_start': period_start,
                'period_end': period_end,
                'file_size': duplicate_upload.file_size,
                'error': 'This file has already been uploaded for the same period',
            }

        excel_upload = ExcelUpload.objects.create(
            user=user,
            file=ContentFile(file_content, name=file_name),
            file_name=file_name,
            file_size=file_size,
            status='PROCESSING',
            period_start=period_start,
            period_end=period_end,
        )

        sales_created = 0
        with transaction.atomic():
            data_df = df.iloc[1:].reset_index(drop=True)
            if data_df.empty:
                raise ValueError('No data rows found after period row')

            date_columns = []
            for col_idx in range(1, data_df.shape[1]):
                col_name = str(data_df.iloc[0, col_idx]).strip()
                if col_name.lower() != 'total' and is_date_column(col_name):
                    date_obj = datetime.strptime(col_name, '%d/%m/%Y').date()
                    date_columns.append((col_idx, date_obj))

            if not date_columns:
                raise ValueError('No valid date columns found')

            product_names = set()
            for row_idx in range(1, data_df.shape[0]):
                product_name = str(data_df.iloc[row_idx, 0]).strip()
                if not product_name or product_name.lower() == 'nan':
                    continue
                product_names.add(Product._normalize_name(product_name))

            existing_products = {p.normalized_name: p for p in Product.objects.all()}
            unknown_products = []
            for normalized_name in product_names:
                if normalized_name not in existing_products:
                    for row_idx in range(1, data_df.shape[0]):
                        original_name = str(data_df.iloc[row_idx, 0]).strip()
                        if Product._normalize_name(original_name) == normalized_name:
                            unknown_products.append(original_name)
                            break

            if unknown_products:
                raise ValueError(
                    'Unknown products found in Excel file: ' + ', '.join(unknown_products) +
                    '. Please ensure all products are created in the Products management section before uploading.'
                )

            for row_idx in range(1, data_df.shape[0]):
                product_name = str(data_df.iloc[row_idx, 0]).strip()
                if not product_name or product_name.lower() == 'nan':
                    continue

                normalized_name = Product._normalize_name(product_name)
                product = existing_products[normalized_name]

                for col_idx, sale_date in date_columns:
                    quantity_str = str(data_df.iloc[row_idx, col_idx]).strip()
                    try:
                        quantity = int(float(quantity_str)) if quantity_str and quantity_str.lower() != 'nan' else 0
                    except (ValueError, TypeError):
                        quantity = 0

                    Sale.objects.create(
                        excel_upload=excel_upload,
                        product=product,
                        sale_date=sale_date,
                        quantity=quantity,
                    )
                    sales_created += 1

        excel_upload.status = 'COMPLETED'
        excel_upload.save()

        return {
            'file_name': file_name,
            'status': 'COMPLETED',
            'upload_id': excel_upload.id,
            'period_start': period_start,
            'period_end': period_end,
            'file_size': excel_upload.file_size,
            'sales_created': sales_created,
        }

    except Exception as e:
        if 'excel_upload' in locals():
            excel_upload.status = 'FAILED'
            excel_upload.save()

        return {
            'file_name': file_name,
            'status': 'FAILED',
            'error': str(e),
        }


def get_quarter_start_end(quarter, year):
    """
    Get the start and end dates of a quarter.
    quarter: 1, 2, 3, or 4
    Returns: (start_date, end_date)
    """
    if quarter == 1:
        return (datetime(year, 1, 1).date(), datetime(year, 3, 31).date())
    elif quarter == 2:
        return (datetime(year, 4, 1).date(), datetime(year, 6, 30).date())
    elif quarter == 3:
        return (datetime(year, 7, 1).date(), datetime(year, 9, 30).date())
    elif quarter == 4:
        return (datetime(year, 10, 1).date(), datetime(year, 12, 31).date())
    else:
        raise ValueError("Quarter must be 1, 2, 3, or 4")


def get_quarter_for_date(date):
    """Get the quarter (1-4) for a given date."""
    return (date.month - 1) // 3 + 1


def get_last_day_of_month(year, month):
    if month == 12:
        return datetime(year, 12, 31).date()
    next_month = datetime(year, month + 1, 1).date()
    return next_month - timedelta(days=1)


def parse_quarter(quarter_value):
    quarter = str(quarter_value or '').strip().upper()
    if quarter not in ('Q1', 'Q2', 'Q3', 'Q4'):
        raise ValueError('Quarter must be one of Q1, Q2, Q3, or Q4')
    return int(quarter[1])


def normalize_kpi_mode(mode):
    mode = str(mode or '').strip().lower()
    if mode not in ('month', 'quarter', 'year'):
        raise ValueError('mode must be one of: month, quarter, year')
    return mode


def resolve_kpi_period(mode, year, month=None, quarter=None):
    """
    Resolve a discrete KPI unit into its calendar dates and covered months.
    Date inputs are intentionally not accepted here.
    """
    mode = normalize_kpi_mode(mode)

    year = int(year)

    if mode == 'month':
        month = int(month)
        if month < 1 or month > 12:
            raise ValueError('Month must be between 1 and 12')
        months = [(year, month)]
        return {
            'mode': mode,
            'year': year,
            'month': month,
            'quarter': None,
            'period_start': datetime(year, month, 1).date(),
            'period_end': get_last_day_of_month(year, month),
            'months': months,
        }

    if mode == 'quarter':
        quarter_number = parse_quarter(quarter)
        start_month = (quarter_number - 1) * 3 + 1
        months = [(year, month_number) for month_number in range(start_month, start_month + 3)]
        period_start, period_end = get_quarter_start_end(quarter_number, year)
        return {
            'mode': mode,
            'year': year,
            'month': None,
            'quarter': f'Q{quarter_number}',
            'period_start': period_start,
            'period_end': period_end,
            'months': months,
        }

    months = [(year, month_number) for month_number in range(1, 13)]
    return {
        'mode': mode,
        'year': year,
        'month': None,
        'quarter': None,
        'period_start': datetime(year, 1, 1).date(),
        'period_end': datetime(year, 12, 31).date(),
        'months': months,
    }


def build_month_lookup_filter(date_field, months):
    month_filter = Q()
    for year, month in months:
        month_filter |= Q(**{f'{date_field}__year': year, f'{date_field}__month': month})
    return month_filter


def iter_dates(start_date, end_date):
    current_date = start_date
    while current_date <= end_date:
        yield current_date
        current_date += timedelta(days=1)


def format_month_label(year, month):
    return datetime(year, month, 1).strftime('%B %Y')


def build_display_sales(period, daily_sales):
    if period['mode'] == 'month':
        return [
            {
                'label': day.isoformat(),
                'period_start': day.isoformat(),
                'period_end': day.isoformat(),
                'quantity': daily_sales.get(day.isoformat(), 0),
            }
            for day in iter_dates(period['period_start'], period['period_end'])
        ]

    monthly_sales = {
        (year, month): 0
        for year, month in period['months']
    }
    for date_str, quantity in daily_sales.items():
        sale_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        key = (sale_date.year, sale_date.month)
        if key in monthly_sales:
            monthly_sales[key] += quantity

    return [
        {
            'label': format_month_label(year, month),
            'period_start': datetime(year, month, 1).date().isoformat(),
            'period_end': get_last_day_of_month(year, month).isoformat(),
            'quantity': monthly_sales[(year, month)],
        }
        for year, month in period['months']
    ]


def build_kpi_dataset(period):
    """
    Aggregate KPI data for one discrete KPI unit. KPIs are always computed from monthly data:
    - Monthly KPI: sales of the month / monthly goal for that month
    - Quarterly KPI: sum of 3 months sales / sum of 3 months goals
    - Yearly KPI: sum of 12 months sales / sum of 12 months goals
    
    Only includes ProductGroups that have sales in the selected period.
    Raises ValueError when required monthly goals are missing for any product group with sales.
    """
    mode = period['mode']
    months_in_period = period['months']

    if mode not in ('month', 'quarter', 'year'):
        raise ValueError(f"Invalid mode: {mode}")

    # Fetch all sales for the period and determine which groups have sales
    sales = Sale.objects.filter(
        build_month_lookup_filter('sale_date', months_in_period)
    ).select_related('product').prefetch_related('product__groups').order_by(
        'sale_date',
        'product_id',
    )

    group_daily_sales = defaultdict(lambda: defaultdict(int))
    group_total_sales = defaultdict(int)
    groups_with_sales = set()
    all_sale_days = set()

    for sale in sales:
        for group in sale.product.groups.all():
            date_key = sale.sale_date.strftime('%Y-%m-%d')
            group_daily_sales[group.id][date_key] += sale.quantity
            group_total_sales[group.id] += sale.quantity
            groups_with_sales.add(group.id)
            all_sale_days.add(date_key)

    # Get ProductGroup objects only for groups with sales
    if groups_with_sales:
        product_groups = list(
            ProductGroup.objects.filter(id__in=groups_with_sales).order_by('name')
        )
    else:
        product_groups = []

    # Load monthly goals for all months in the period (for all groups with sales)
    if product_groups and months_in_period:
        goal_filters = Q()
        for year, month in months_in_period:
            goal_filters |= Q(year=year, month=month)

        monthly_goals = MonthlyGoal.objects.filter(
            goal_filters,
            product_group__in=product_groups,
        ).select_related('product_group')

        # Create a lookup table: (group_id, year, month) -> goal_quantity
        monthly_goal_lookup = {
            (goal.product_group_id, goal.year, goal.month): goal.goal_quantity
            for goal in monthly_goals
        }

        # Validate that all required monthly goals exist
        missing_goals = []
        for group in product_groups:
            for year, month in months_in_period:
                key = (group.id, year, month)
                if key not in monthly_goal_lookup:
                    missing_goals.append(f"{group.name} ({month:02d}/{year})")

        if missing_goals:
            raise ValueError(
                f"Monthly goals are missing for the following product groups in the selected "
                f"period: {', '.join(missing_goals)}. Please set monthly goals in the Products "
                "management section."
            )
    else:
        monthly_goal_lookup = {}

    # Sort sale days
    days = sorted(all_sale_days)

    # Build KPI snapshots
    kpi_snapshots = []
    for group in product_groups:
        daily_sales = dict(group_daily_sales.get(group.id, {}))
        total_sales = group_total_sales.get(group.id, 0)
        
        goal_sum = sum(
            monthly_goal_lookup.get((group.id, year, month), 0)
            for year, month in months_in_period
        )
        
        realization_rate = (total_sales / goal_sum * 100) if goal_sum > 0 else 0

        kpi_snapshots.append({
            'product_group': group.id,
            'product_group_id': group.id,
            'product_group_name': group.name,
            'period_start': period['period_start'].strftime('%Y-%m-%d'),
            'period_end': period['period_end'].strftime('%Y-%m-%d'),
            'period_type': mode,
            'total_sales': total_sales,
            'goal_sum': goal_sum,
            'monthly_goal_sum': goal_sum,
            'realization_rate': round(realization_rate, 1),
            'daily_sales': daily_sales,
        })

    return {
        'days': days,
        'kpi_snapshots': kpi_snapshots,
    }


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsAdmin])
def register_view(request):
    """
    Register a new user with email and password.
    Optional: first_name, last_name, role (default: viewer)
    Requires admin authentication.
    """
    email = request.data.get('email', '').strip().lower()
    password = request.data.get('password', '')
    if password is None:
        password = ''
    first_name = request.data.get('first_name', '').strip()
    last_name = request.data.get('last_name', '').strip()
    role = request.data.get('role', 'viewer')
    
    # Validate required fields
    if not email or not password:
        return Response(
            {'error': 'Email and password are required'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Validate role
    if role not in ['admin', 'employee', 'viewer']:
        return Response(
            {'error': 'Invalid role. Must be admin, employee, or viewer'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Check if email already exists (case-insensitive)
    if User.objects.filter(email__iexact=email).exists():
        return Response(
            {'error': 'Email already registered'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Validate password length
    if len(password) < 6:
        return Response(
            {'error': 'Password must be at least 6 characters long'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        # Create new user with email as username
        user = User.objects.create_user(
            username=email,  # Use email as username (must be unique)
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            role=role,
            is_active=True  # Active by default
        )
        
        return Response({
            'message': 'User created successfully',
            'user': {
                'id': user.id,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'role': user.role,
            }
        }, status=status.HTTP_201_CREATED)
        
    except Exception as e:
        return Response(
            {'error': str(e)},
            status=status.HTTP_400_BAD_REQUEST
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsAdmin])
def create_user_view(request):
    """
    Create a new user with auto-generated password and send email notification.
    Requires admin authentication.
    Accepts: email, first_name, last_name, role (employee or viewer)
    """
    email = request.data.get('email', '').strip().lower()
    first_name = request.data.get('first_name', '').strip()
    last_name = request.data.get('last_name', '').strip()
    role = request.data.get('role', '').strip()

    # Validate required fields
    if not email or not first_name or not last_name or not role:
        return Response(
            {'error': 'All fields are required: email, first_name, last_name, role'},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Validate role
    if role not in ['employee', 'viewer']:
        return Response(
            {'error': 'Invalid role. Must be employee or viewer'},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Ensure unique email (case-insensitive)
    if User.objects.filter(email__iexact=email).exists():
        return Response(
            {'error': 'Email already registered'},
            status=status.HTTP_409_CONFLICT
        )

    try:
        generated_password = generate_secure_password()

        user = User.objects.create_user(
            username=email,
            email=email,
            first_name=first_name,
            last_name=last_name,
            role=role,
            is_active=True,
            password=generated_password,
        )

        email_error = None
        try:
            send_welcome_email(first_name, last_name, email, generated_password)
        except Exception as e:
            email_error = str(e)
            print(f"Failed to send welcome email to {email}: {email_error}")

        response_data = {
            'message': 'User created successfully',
            'user': {
                'id': user.id,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'role': user.role,
            }
        }

        if email_error:
            response_data['warning'] = f"Email sending failed: {email_error}"

        return Response(response_data, status=status.HTTP_201_CREATED)

    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def upload_excel_view(request):
    """
    Upload Excel file for KPI processing.
    Requires employee or admin authentication.
    Parses Excel file, extracts period and sales data, creates database records.
    """
    if 'file' not in request.FILES:
        return Response(
            {'error': 'No file provided'},
            status=status.HTTP_400_BAD_REQUEST
        )

    result = _process_excel_file_upload(request.FILES['file'], request.user)
    if result['status'] == 'COMPLETED':
        return Response(result, status=status.HTTP_201_CREATED)

    return Response(
        {'error': result.get('error', 'Upload failed')},
        status=status.HTTP_400_BAD_REQUEST
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def upload_excel_batch_view(request):
    """
    Upload multiple Excel files in a single batch.
    """
    files = request.FILES.getlist('files')
    if not files and 'file' in request.FILES:
        files = [request.FILES['file']]

    if not files:
        return Response(
            {'error': 'No files provided. Use the "files" field in multipart/form-data.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    results = []
    successful_uploads = 0
    failed_uploads = 0
    skipped_uploads = 0

    for excel_file in files:
        result = _process_excel_file_upload(excel_file, request.user)
        results.append(result)

        if result['status'] == 'COMPLETED':
            successful_uploads += 1
        elif result['status'] == 'FAILED':
            failed_uploads += 1
        elif result['status'] == 'SKIPPED':
            skipped_uploads += 1

    response_data = {
        'message': 'Batch upload completed',
        'total_files': len(results),
        'successful_uploads': successful_uploads,
        'failed_uploads': failed_uploads,
        'skipped_uploads': skipped_uploads,
        'results': results,
    }

    return Response(response_data, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsViewer])
def history_view(request):
    """
    Get upload history.
    - Employees see only their own uploads
    - Viewers and Admins see all uploads from all users
    """
    if request.user.role == 'employee':
        uploads = ExcelUpload.objects.filter(user=request.user).order_by('-upload_date')
    else:
        # Admin and Viewer see all uploads
        uploads = ExcelUpload.objects.all().order_by('-upload_date')
    
    # Calculate total file size
    total_size = 0
    data = []
    for upload in uploads:
        # Calculate total records from Sales related to this upload
        total_records = Sale.objects.filter(excel_upload=upload).count()
        
        file_size = get_upload_file_size(upload)
        total_size += file_size
        
        # Get uploader info
        uploader_info = None
        if request.user.role != 'employee':
            uploader_info = {
                'name': upload.user.first_name,
                'last_name': upload.user.last_name,
                'role': upload.user.role
            }
        
        data.append({
            'id': upload.id,
            'file_name': upload.file_name,
            'upload_date': upload.upload_date.strftime('%Y-%m-%d %H:%M'),
            'period_start': upload.period_start.strftime('%Y-%m-%d') if upload.period_start else None,
            'period_end': upload.period_end.strftime('%Y-%m-%d') if upload.period_end else None,
            'status': upload.status,
            'records': total_records,
            'file_size': file_size,
            'size': format_file_size(file_size),
            'size_display': format_file_size(file_size),
            'uploader': uploader_info
        })
    
    return Response({
        'uploads': data,
        'total_size': total_size,
        'total_size_display': format_file_size(total_size),
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsViewer])
def upload_data_view(request, upload_id):
    """
    Get Excel data for a specific upload.
    Returns the raw data from the uploaded Excel file.
    """
    try:
        excel_upload = ExcelUpload.objects.get(id=upload_id)
    except ExcelUpload.DoesNotExist:
        return Response(
            {'error': 'Upload not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Check permissions: employees see only their uploads, others see all
    if request.user.role == 'employee' and excel_upload.user != request.user:
        return Response(
            {'error': 'Access denied'},
            status=status.HTTP_403_FORBIDDEN
        )
    
    try:
        import pandas as pd
        # Read the Excel file
        df = pd.read_excel(excel_upload.file.path, header=None)
        
        # Convert to list of lists for JSON serialization
        data = []
        for _, row in df.iterrows():
            data.append([str(cell) if pd.notna(cell) else '' for cell in row])
        
        return Response({
            'upload_id': upload_id,
            'file_name': excel_upload.file_name,
            'data': data
        }, status=status.HTTP_200_OK)
        
    except Exception as e:
        return Response(
            {'error': f'Error reading Excel file: {str(e)}'},
            status=status.HTTP_400_BAD_REQUEST
        )


# Product Group Management Views
@api_view(['DELETE'])
@permission_classes([IsAuthenticated, IsEmployee])
def delete_upload_view(request, upload_id):
    """
    Delete an uploaded Excel file and all associated data.
    - Admins can delete any upload
    - Employees can only delete their own uploads
    - Viewers cannot delete
    
    Deletion process (transactional):
    1. Verify upload exists and user has permission
    2. Delete all Sale records created from this upload
    3. Delete/invalidate KPISnapshot records that depend on removed sales
    4. Delete the physical file from storage
    5. Delete the ExcelUpload record
    """
    try:
        excel_upload = ExcelUpload.objects.get(id=upload_id)
    except ExcelUpload.DoesNotExist:
        return Response(
            {'error': 'Upload not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Check permissions: employees can only delete their own uploads, admins can delete any
    if request.user.role != 'admin' and excel_upload.user != request.user:
        return Response(
            {'error': 'Permission denied: You can only delete your own uploads'},
            status=status.HTTP_403_FORBIDDEN
        )
    
    try:
        with transaction.atomic():
            # Get all sales from this upload to identify affected KPI snapshots
            sales = Sale.objects.filter(excel_upload=excel_upload)
            
            # Get all product groups affected by these sales
            affected_group_ids = set()
            for sale in sales:
                for group in sale.product.groups.all():
                    affected_group_ids.add(group.id)
            
            # Delete all KPI snapshots for affected groups and overlapping periods
            # Snapshots are derived from fixed month/quarter/year units. Delete
            # affected groups and let the next KPI request rebuild deterministically.
            if affected_group_ids:
                KPISnapshot.objects.filter(
                    product_group_id__in=affected_group_ids
                ).delete()
            
            # Delete all sales from this upload
            sales.delete()
            
            # Delete the physical file if it exists
            file_path = None
            if excel_upload.file:
                file_path = excel_upload.file.path
                try:
                    import os
                    if os.path.exists(file_path):
                        os.remove(file_path)
                except Exception as e:
                    print(f"Warning: Failed to delete physical file {file_path}: {str(e)}")
                    # Don't fail the entire operation if file deletion fails
            
            # Store upload info for response before deletion
            upload_info = {
                'id': excel_upload.id,
                'file_name': excel_upload.file_name,
                'upload_date': excel_upload.upload_date.strftime('%Y-%m-%d %H:%M')
            }
            
            # Delete the ExcelUpload record
            excel_upload.delete()
            
            return Response({
                'message': 'Upload deleted successfully',
                'upload': upload_info
            }, status=status.HTTP_200_OK)
        
    except Exception as e:
        import traceback
        print(f"Error deleting upload {upload_id}: {str(e)}")
        print(traceback.format_exc())
        return Response(
            {'error': f'Error deleting upload: {str(e)}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def product_groups_view(request):
    """
    List all product groups or create a new one.
    Requires employee or admin authentication.
    """
    if request.method == 'GET':
        try:
            groups = ProductGroup.objects.prefetch_related('products').order_by('name')
            data = []
            for group in groups:
                data.append({
                    'id': group.id,
                    'name': group.name,
                    'product_count': group.products.count()
                })
            return Response({'product_groups': data}, status=status.HTTP_200_OK)
        except Exception as e:
            import traceback
            print(f"Error fetching product groups: {str(e)}")
            print(traceback.format_exc())
            return Response(
                {'error': f'Error fetching product groups: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    elif request.method == 'POST':
        name = request.data.get('name')
        
        if not name:
            return Response(
                {'error': 'Name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            group = ProductGroup.objects.create(name=name)
            return Response({
                'id': group.id,
                'name': group.name,
                'product_count': 0
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated, IsEmployee])
def product_group_detail_view(request, group_id):
    """
    Get, update, or delete a specific product group.
    Requires employee or admin authentication.
    """
    try:
        group = ProductGroup.objects.prefetch_related('products').get(id=group_id)
    except ProductGroup.DoesNotExist:
        return Response(
            {'error': 'Product group not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        products = [{'id': p.id, 'name': p.name} for p in group.products.all()]
        return Response({
            'id': group.id,
            'name': group.name,
            'products': products
        }, status=status.HTTP_200_OK)
    
    elif request.method == 'PUT':
        name = request.data.get('name')
        product_ids = request.data.get('product_ids', [])
        
        if not name:
            return Response(
                {'error': 'Name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            group.name = name
            
            # Update products if provided
            if product_ids is not None:
                products = Product.objects.filter(id__in=product_ids)
                group.products.set(products)
            
            group.save()
            
            products_data = [{'id': p.id, 'name': p.name} for p in group.products.all()]
            return Response({
                'id': group.id,
                'name': group.name,
                'products': products_data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    elif request.method == 'DELETE':
        detached_products_count = group.products.count()

        with transaction.atomic():
            if detached_products_count:
                # Keep products intact by removing only their link to this group.
                group.products.clear()

            group.delete()

        return Response(
            {
                'message': 'Product group deleted successfully',
                'detached_products_count': detached_products_count,
            },
            status=status.HTTP_200_OK
        )


# Product Management Views
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def products_view(request):
    """
    List all products or create a new one.
    Requires employee or admin authentication.
    """
    if request.method == 'GET':
        try:
            products = Product.objects.all().prefetch_related('groups').order_by('name')
            data = []
            for product in products:
                groups = [{'id': g.id, 'name': g.name} for g in product.groups.all()]
                data.append({
                    'id': product.id,
                    'name': product.name,
                    'groups': groups
                })
            return Response({'products': data}, status=status.HTTP_200_OK)
        except Exception as e:
            import traceback
            error_msg = f"Error fetching products: {str(e)}\n{traceback.format_exc()}"
            print(error_msg)
            return Response(
                {'error': str(e)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    elif request.method == 'POST':
        name = request.data.get('name')
        group_ids = request.data.get('group_ids', [])
        
        if not name:
            return Response(
                {'error': 'Name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            product = Product.objects.create(name=name)
            
            # Add groups if provided
            if group_ids:
                groups = ProductGroup.objects.filter(id__in=group_ids)
                product.groups.set(groups)
            
            groups_data = [{'id': g.id, 'name': g.name} for g in product.groups.all()]
            return Response({
                'id': product.id,
                'name': product.name,
                'groups': groups_data
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated, IsEmployee])
def product_detail_view(request, product_id):
    """
    Get, update, or delete a specific product.
    Requires employee or admin authentication.
    """
    try:
        product = Product.objects.prefetch_related('groups').get(id=product_id)
    except Product.DoesNotExist:
        return Response(
            {'error': 'Product not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        groups = [{'id': g.id, 'name': g.name} for g in product.groups.all()]
        return Response({
            'id': product.id,
            'name': product.name,
            'groups': groups
        }, status=status.HTTP_200_OK)
    
    elif request.method == 'PUT':
        name = request.data.get('name')
        group_ids = request.data.get('group_ids', [])
        
        if not name:
            return Response(
                {'error': 'Name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            product.name = name
            if group_ids is not None:
                groups = ProductGroup.objects.filter(id__in=group_ids)
                product.groups.set(groups)
            product.save()
            
            groups_data = [{'id': g.id, 'name': g.name} for g in product.groups.all()]
            return Response({
                'id': product.id,
                'name': product.name,
                'groups': groups_data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    elif request.method == 'DELETE':
        product.delete()
        return Response(
            {'message': 'Product deleted successfully'},
            status=status.HTTP_200_OK
        )


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsViewer])
def kpi_view(request):
    """
    Get KPI data for a specific upload.
    Returns KPI results and period days for the frontend KPI page.
    """
    upload_id = request.GET.get('upload_id')
    if not upload_id:
        return Response(
            {'error': 'upload_id parameter is required'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        excel_upload = ExcelUpload.objects.get(id=upload_id)
    except ExcelUpload.DoesNotExist:
        return Response(
            {'error': 'Upload not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Check permissions: employees see only their uploads, others see all
    if request.user.role == 'employee' and excel_upload.user != request.user:
        return Response(
            {'error': 'Access denied'},
            status=status.HTTP_403_FORBIDDEN
        )

    return Response(
        {
            'error': (
                'Upload-based KPI calculation is no longer supported. '
                'Use /api/period-kpi/ with mode plus year/month, year/quarter, or year.'
            )
        },
        status=status.HTTP_400_BAD_REQUEST
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsViewer])
def period_kpi_view(request):
    """
    Generate KPI data for a specific business period with explicit mode selection.
    Accepts:
    - mode: 'Month', 'Quarter', or 'Year'
    - Month mode: year, month
    - Quarter mode: year, quarter
    - Year mode: year

    Converts the selected business period into exact calendar bounds,
    aggregates sales and goals for that period, computes KPIs, stores snapshots,
    and returns the results.
    """
    forbidden_parameters = {
        'start_date', 'end_date', 'from_date', 'to_date',
        'start_year', 'end_year', 'start_month', 'end_month',
        'start_quarter', 'end_quarter',
    }
    supplied_parameters = set(request.data.keys())
    forbidden_supplied = sorted(supplied_parameters & forbidden_parameters)
    if forbidden_supplied:
        return Response(
            {
                'error': (
                    'KPI requests must use discrete period parameters only. '
                    f'Remove unsupported parameters: {", ".join(forbidden_supplied)}'
                )
            },
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        mode = normalize_kpi_mode(request.data.get('mode'))
    except ValueError as exc:
        return Response(
            {'error': str(exc)},
            status=status.HTTP_400_BAD_REQUEST
        )

    expected_parameters = {'mode', 'year'}
    if mode == 'month':
        expected_parameters.add('month')
    elif mode == 'quarter':
        expected_parameters.add('quarter')

    unexpected_parameters = sorted(supplied_parameters - expected_parameters)
    missing_parameters = sorted(expected_parameters - supplied_parameters)
    if unexpected_parameters or missing_parameters:
        return Response(
            {
                'error': (
                    'Invalid period parameters. '
                    f'Required: {", ".join(sorted(expected_parameters))}. '
                    f'Missing: {", ".join(missing_parameters) or "none"}. '
                    f'Unexpected: {", ".join(unexpected_parameters) or "none"}.'
                )
            },
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        period = resolve_kpi_period(
            mode,
            request.data.get('year'),
            month=request.data.get('month'),
            quarter=request.data.get('quarter'),
        )
        kpi_data = build_kpi_dataset(period)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    start_date = period['period_start']
    end_date = period['period_end']
    insight_month = period['months'][-1] if period['months'] else None

    group_map = {
        group.id: group
        for group in ProductGroup.objects.filter(
            id__in=[snapshot['product_group_id'] for snapshot in kpi_data['kpi_snapshots']]
        )
    }

    for snapshot_data in kpi_data['kpi_snapshots']:
        ai_insight = generate_ai_insight(
            group_map.get(snapshot_data['product_group_id']),
            insight_month,
            snapshot_data['realization_rate'],
        )
        snapshot_data.update(ai_insight)

        snapshot_data['display_granularity'] = 'daily' if mode == 'month' else 'monthly'
        snapshot_data['display_sales'] = build_display_sales(
            period,
            snapshot_data['daily_sales'],
        )
        snapshot_data['business_insight'] = build_kpi_business_insight(
            snapshot_data,
            snapshot_data,
        )

        KPISnapshot.objects.update_or_create(
            period_start=start_date,
            period_end=end_date,
            product_group_id=snapshot_data['product_group_id'],
            defaults={
                'total_sales': snapshot_data['total_sales'],
                'monthly_goal_sum': snapshot_data['monthly_goal_sum'],
                'realization_rate': snapshot_data['realization_rate'],
                'daily_sales': snapshot_data['daily_sales'],
            },
        )

    display_granularity = 'daily' if mode == 'month' else 'monthly'
    display_days = [
        item['label']
        for item in build_display_sales(period, {})
    ]

    return Response({
        'mode': mode,
        'period_type': mode,
        'year': period['year'],
        'month': period['month'],
        'quarter': period['quarter'],
        'period_start': start_date.strftime('%Y-%m-%d'),
        'period_end': end_date.strftime('%Y-%m-%d'),
        'days': display_days,
        'display_granularity': display_granularity,
        'kpi_snapshots': kpi_data['kpi_snapshots'],
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsViewer])
def export_kpi_view(request):
    """
    Export KPI data to Excel file based on selected period and mode.
    
    Query parameters:
    - mode: 'Month', 'Quarter', or 'Year' (required)
    - Month mode: year, month
    - Quarter mode: year, quarter
    - Year mode: year
    
    Returns an Excel workbook with:
    - Product Groups as rows
    - Daily or monthly sales display columns, depending on the selected mode
    - KPI summary columns
    - Imported AI predictive context columns
    """
    from django.http import FileResponse
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    
    forbidden_parameters = {
        'start_date', 'end_date', 'from_date', 'to_date',
        'start_year', 'end_year', 'start_month', 'end_month',
        'start_quarter', 'end_quarter',
    }
    supplied_parameters = set(request.GET.keys())
    forbidden_supplied = sorted(supplied_parameters & forbidden_parameters)
    if forbidden_supplied:
        return Response(
            {
                'error': (
                    'KPI export requests must use discrete period parameters only. '
                    f'Remove unsupported parameters: {", ".join(forbidden_supplied)}'
                )
            },
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        mode = normalize_kpi_mode(request.GET.get('mode'))
    except ValueError as exc:
        return Response(
            {'error': str(exc)},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    expected_parameters = {'mode', 'year'}
    if mode == 'month':
        expected_parameters.add('month')
    elif mode == 'quarter':
        expected_parameters.add('quarter')

    unexpected_parameters = sorted(supplied_parameters - expected_parameters)
    missing_parameters = sorted(expected_parameters - supplied_parameters)
    if unexpected_parameters or missing_parameters:
        return Response(
            {
                'error': (
                    'Invalid period parameters. '
                    f'Required: {", ".join(sorted(expected_parameters))}. '
                    f'Missing: {", ".join(missing_parameters) or "none"}. '
                    f'Unexpected: {", ".join(unexpected_parameters) or "none"}.'
                )
            },
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        period = resolve_kpi_period(
            mode,
            request.GET.get('year'),
            month=request.GET.get('month'),
            quarter=request.GET.get('quarter'),
        )
        kpi_data = build_kpi_dataset(period)
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    start_date = period['period_start']
    end_date = period['period_end']
    insight_month = period['months'][-1] if period['months'] else None

    group_map = {
        group.id: group
        for group in ProductGroup.objects.filter(
            id__in=[snapshot['product_group_id'] for snapshot in kpi_data['kpi_snapshots']]
        )
    }

    display_labels = [
        item['label']
        for item in build_display_sales(period, {})
    ]

    for snapshot in kpi_data['kpi_snapshots']:
        snapshot.update(
            generate_ai_insight(
                group_map.get(snapshot['product_group_id']),
                insight_month,
                snapshot['realization_rate'],
            )
        )
        snapshot['display_sales'] = build_display_sales(period, snapshot['daily_sales'])
        snapshot['business_insight'] = build_kpi_business_insight(snapshot, snapshot)
    
    try:
        wb = Workbook()
        ws = wb.active
        ws.title = "KPI Report"
        
        header_fill = PatternFill(start_color="4472C4", end_color="4472C4", fill_type="solid")
        header_font = Font(bold=True, color="FFFFFF")
        border = Border(
            left=Side(style='thin'),
            right=Side(style='thin'),
            top=Side(style='thin'),
            bottom=Side(style='thin')
        )
        center_alignment = Alignment(horizontal='center', vertical='center')
        
        headers = (
            ['Product Group']
            + display_labels
            + [
                'Total Sales',
                'Goal',
                'Realization Rate',
                'Status',
                'Seasonal Context',
                'Forecast',
                'Recommendation',
            ]
        )
        
        for col_idx, header in enumerate(headers, 1):
            cell = ws.cell(row=1, column=col_idx, value=header)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_alignment
            cell.border = border
        
        for row_idx, snapshot in enumerate(kpi_data['kpi_snapshots'], 2):
            display_sales = {
                item['label']: item['quantity']
                for item in snapshot['display_sales']
            }
            
            cell = ws.cell(row=row_idx, column=1, value=snapshot['product_group_name'])
            cell.border = border
            
            for col_idx, display_label in enumerate(display_labels, 2):
                quantity = display_sales.get(display_label, 0)
                cell = ws.cell(row=row_idx, column=col_idx, value=quantity if quantity > 0 else '')
                cell.border = border
                cell.alignment = center_alignment
            
            total_sales_col = len(display_labels) + 2
            cell = ws.cell(row=row_idx, column=total_sales_col, value=snapshot['total_sales'])
            cell.border = border
            cell.alignment = center_alignment
            cell.font = Font(bold=True)
            
            goal_col = len(display_labels) + 3
            cell = ws.cell(row=row_idx, column=goal_col, value=snapshot['monthly_goal_sum'])
            cell.border = border
            cell.alignment = center_alignment
            
            realization_col = len(display_labels) + 4
            business_insight = snapshot['business_insight']
            cell = ws.cell(
                row=row_idx,
                column=realization_col,
                value=business_insight['realization_rate_display'],
            )
            cell.border = border
            cell.alignment = center_alignment

            status_col = len(display_labels) + 5
            cell = ws.cell(
                row=row_idx,
                column=status_col,
                value=business_insight['status'],
            )
            cell.border = border
            cell.alignment = center_alignment

            seasonal_context_col = len(display_labels) + 6
            cell = ws.cell(
                row=row_idx,
                column=seasonal_context_col,
                value=business_insight['seasonal_context'],
            )
            cell.border = border
            cell.alignment = Alignment(wrap_text=True, vertical='top')

            forecast_col = len(display_labels) + 7
            cell = ws.cell(
                row=row_idx,
                column=forecast_col,
                value=business_insight['forecast'],
            )
            cell.border = border
            cell.alignment = center_alignment

            recommendation_col = len(display_labels) + 8
            cell = ws.cell(
                row=row_idx,
                column=recommendation_col,
                value=business_insight['recommendation'],
            )
            cell.border = border
            cell.alignment = Alignment(wrap_text=True, vertical='top')
        
        ws.column_dimensions['A'].width = 20
        for col_idx in range(2, len(headers) + 1):
            header = headers[col_idx - 1]
            if header in ('Seasonal Context', 'Recommendation'):
                ws.column_dimensions[get_column_letter(col_idx)].width = 40
            elif header in ('Status', 'Realization Rate'):
                ws.column_dimensions[get_column_letter(col_idx)].width = 18
            else:
                ws.column_dimensions[get_column_letter(col_idx)].width = 12
        
        from io import BytesIO
        output = BytesIO()
        wb.save(output)
        output.seek(0)
        
        filename = f"KPI_Report_{mode}_{start_date.strftime('%Y%m%d')}_to_{end_date.strftime('%Y%m%d')}.xlsx"
        response = FileResponse(
            output,
            as_attachment=True,
            filename=filename,
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        return response
    
    except Exception as e:
        import traceback
        print(f"Error generating KPI export: {str(e)}")
        print(traceback.format_exc())
        return Response(
            {'error': f'Error generating export: {str(e)}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


# Monthly Goals Management Views
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def monthly_goals_view(request):
    """
    List all monthly goals or create a new one.
    Requires employee or admin authentication.
    """
    if request.method == 'GET':
        try:
            goals = MonthlyGoal.objects.select_related('product_group').order_by('product_group__name', 'year', 'month')
            data = []
            for goal in goals:
                data.append({
                    'id': goal.id,
                    'product_group': {
                        'id': goal.product_group.id,
                        'name': goal.product_group.name
                    },
                    'year': goal.year,
                    'month': goal.month,
                    'goal_quantity': goal.goal_quantity
                })
            return Response({'monthly_goals': data}, status=status.HTTP_200_OK)
        except Exception as e:
            import traceback
            print(f"Error fetching monthly goals: {str(e)}")
            print(traceback.format_exc())
            return Response(
                {'error': f'Error fetching monthly goals: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    elif request.method == 'POST':
        product_group_id = request.data.get('product_group_id')
        year = request.data.get('year')
        month = request.data.get('month')
        goal_quantity = request.data.get('goal_quantity')

        if not all([product_group_id, year, month, goal_quantity is not None]):
            return Response(
                {'error': 'All fields are required: product_group_id, year, month, goal_quantity'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            year = int(year)
            month = int(month)
            goal_quantity = int(goal_quantity)

            if month < 1 or month > 12:
                return Response(
                    {'error': 'Month must be between 1 and 12'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Check if goal already exists for this group/month/year
            if MonthlyGoal.objects.filter(
                product_group_id=product_group_id,
                year=year,
                month=month
            ).exists():
                return Response(
                    {'error': 'Monthly goal already exists for this product group and period'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            goal = MonthlyGoal.objects.create(
                product_group_id=product_group_id,
                year=year,
                month=month,
                goal_quantity=goal_quantity
            )
            return Response({
                'id': goal.id,
                'product_group': {
                    'id': goal.product_group.id,
                    'name': goal.product_group.name
                },
                'year': goal.year,
                'month': goal.month,
                'goal_quantity': goal.goal_quantity
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated, IsEmployee])
def monthly_goal_detail_view(request, goal_id):
    """
    Get, update, or delete a specific monthly goal.
    Requires employee or admin authentication.
    """
    try:
        goal = MonthlyGoal.objects.select_related('product_group').get(id=goal_id)
    except MonthlyGoal.DoesNotExist:
        return Response(
            {'error': 'Monthly goal not found'},
            status=status.HTTP_404_NOT_FOUND
        )

    if request.method == 'GET':
        return Response({
            'id': goal.id,
            'product_group': {
                'id': goal.product_group.id,
                'name': goal.product_group.name
            },
            'year': goal.year,
            'month': goal.month,
            'goal_quantity': goal.goal_quantity
        }, status=status.HTTP_200_OK)

    elif request.method == 'PUT':
        product_group_id = request.data.get('product_group_id', goal.product_group_id)
        year = request.data.get('year', goal.year)
        month = request.data.get('month', goal.month)
        goal_quantity = request.data.get('goal_quantity', goal.goal_quantity)

        try:
            year = int(year)
            month = int(month)
            goal_quantity = int(goal_quantity)

            if month < 1 or month > 12:
                return Response(
                    {'error': 'Month must be between 1 and 12'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Check if another goal exists for this group/month/year (excluding current)
            if MonthlyGoal.objects.filter(
                product_group_id=product_group_id,
                year=year,
                month=month
            ).exclude(id=goal_id).exists():
                return Response(
                    {'error': 'Monthly goal already exists for this product group and period'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            goal.product_group_id = product_group_id
            goal.year = year
            goal.month = month
            goal.goal_quantity = goal_quantity
            goal.save()

            return Response({
                'id': goal.id,
                'product_group': {
                    'id': goal.product_group.id,
                    'name': goal.product_group.name
                },
                'year': goal.year,
                'month': goal.month,
                'goal_quantity': goal.goal_quantity
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )

    elif request.method == 'DELETE':
        goal.delete()
        return Response(
            {'message': 'Monthly goal deleted successfully'},
            status=status.HTTP_200_OK
        )


@api_view(['POST'])
@permission_classes([IsAuthenticated, IsEmployee])
def monthly_goals_batch_view(request):
    """
    Create multiple monthly goals in batch.
    Accepts {"goals": [{"product_group": int, "year": int, "month": int, "goal_quantity": int}, ...]}
    Returns batch processing results with status for each goal.
    Requires employee or admin authentication.
    """
    goals_data = request.data.get('goals', [])

    if not goals_data or not isinstance(goals_data, list):
        return Response(
            {'error': 'Request must contain a "goals" array'},
            status=status.HTTP_400_BAD_REQUEST
        )

    if len(goals_data) == 0:
        return Response(
            {'error': 'Goals array cannot be empty'},
            status=status.HTTP_400_BAD_REQUEST
        )

    results = []
    total_created = 0
    total_updated = 0
    total_failed = 0

    for i, goal_data in enumerate(goals_data):
        try:
            # Validate required fields
            product_group_id = goal_data.get('product_group', goal_data.get('product_group_id'))
            year = goal_data.get('year')
            month = goal_data.get('month')
            goal_quantity = goal_data.get('goal_quantity')

            if not all([product_group_id, year, month, goal_quantity is not None]):
                results.append({
                    'index': i,
                    'status': 'FAILED',
                    'product_group': product_group_id,
                    'year': year,
                    'month': month,
                    'goal_quantity': goal_quantity,
                    'error': 'Missing required fields: product_group, year, month, goal_quantity',
                })
                total_failed += 1
                continue

            # Validate data types and ranges
            try:
                product_group_id = int(product_group_id)
                year = int(year)
                month = int(month)
                goal_quantity = int(goal_quantity)
            except (ValueError, TypeError):
                results.append({
                    'index': i,
                    'status': 'FAILED',
                    'product_group': goal_data.get('product_group', goal_data.get('product_group_id')),
                    'year': goal_data.get('year'),
                    'month': goal_data.get('month'),
                    'goal_quantity': goal_data.get('goal_quantity'),
                    'error': 'Invalid data types: product_group, year, month, and goal_quantity must be integers',
                })
                total_failed += 1
                continue

            if month < 1 or month > 12:
                results.append({
                    'index': i,
                    'status': 'FAILED',
                    'product_group': product_group_id,
                    'year': year,
                    'month': month,
                    'goal_quantity': goal_quantity,
                    'error': 'Month must be between 1 and 12',
                })
                total_failed += 1
                continue

            if goal_quantity <= 0:
                results.append({
                    'index': i,
                    'status': 'FAILED',
                    'product_group': product_group_id,
                    'year': year,
                    'month': month,
                    'goal_quantity': goal_quantity,
                    'error': 'Goal quantity must be a positive integer',
                })
                total_failed += 1
                continue

            # Check if product group exists
            try:
                product_group = ProductGroup.objects.get(id=product_group_id)
            except ProductGroup.DoesNotExist:
                results.append({
                    'index': i,
                    'status': 'FAILED',
                    'product_group': product_group_id,
                    'year': year,
                    'month': month,
                    'goal_quantity': goal_quantity,
                    'error': f'Product group with id {product_group_id} does not exist',
                })
                total_failed += 1
                continue

            goal, created = MonthlyGoal.objects.update_or_create(
                product_group=product_group,
                year=year,
                month=month,
                defaults={'goal_quantity': goal_quantity},
            )
            row_status = 'CREATED' if created else 'UPDATED'
            results.append({
                'index': i,
                'product_group': goal.product_group_id,
                'year': goal.year,
                'month': goal.month,
                'goal_quantity': goal.goal_quantity,
                'status': row_status,
            })
            if created:
                total_created += 1
            else:
                total_updated += 1

        except Exception as e:
            results.append({
                'index': i,
                'status': 'FAILED',
                'error': f'Unexpected error: {str(e)}',
                'product_group': goal_data.get('product_group', goal_data.get('product_group_id')),
                'year': goal_data.get('year'),
                'month': goal_data.get('month'),
                'goal_quantity': goal_data.get('goal_quantity'),
            })
            total_failed += 1

    return Response({
        'message': 'Batch goals processed',
        'total': len(goals_data),
        'created': total_created,
        'updated': total_updated,
        'failed': total_failed,
        'results': results
    }, status=status.HTTP_200_OK)


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated, IsEmployee])
def monthly_goals_batch_delete_view(request):
    """
    Delete multiple monthly goals in batch.
    Accepts {"goal_ids": [int, int, ...]}
    Returns batch processing results with status for each deletion.
    Requires employee or admin authentication.
    """
    goal_ids = request.data.get('goal_ids', [])

    if not goal_ids or not isinstance(goal_ids, list):
        return Response(
            {'error': 'Request must contain a "goal_ids" array'},
            status=status.HTTP_400_BAD_REQUEST
        )

    if len(goal_ids) == 0:
        return Response(
            {'error': 'Goal IDs array cannot be empty'},
            status=status.HTTP_400_BAD_REQUEST
        )

    results = []
    total_deleted = 0
    total_failed = 0

    for i, goal_id in enumerate(goal_ids):
        try:
            # Validate goal_id is an integer
            goal_id = int(goal_id)
            
            # Try to get and delete the goal
            goal = MonthlyGoal.objects.get(id=goal_id)
            goal.delete()
            
            results.append({
                'index': i,
                'status': 'DELETED',
                'goal_id': goal_id
            })
            total_deleted += 1

        except MonthlyGoal.DoesNotExist:
            results.append({
                'index': i,
                'status': 'FAILED',
                'error': f'Goal with id {goal_id} does not exist',
                'goal_id': goal_id
            })
            total_failed += 1
        except (ValueError, TypeError):
            results.append({
                'index': i,
                'status': 'FAILED',
                'error': 'Invalid goal ID format',
                'goal_id': goal_id
            })
            total_failed += 1
        except Exception as e:
            results.append({
                'index': i,
                'status': 'FAILED',
                'error': f'Unexpected error: {str(e)}',
                'goal_id': goal_id
            })
            total_failed += 1

    return Response({
        'message': 'Batch goals deletion processed',
        'total': len(goal_ids),
        'deleted': total_deleted,
        'failed': total_failed,
        'results': results
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def dashboard_stats_view(request):
    """
    Get dashboard statistics based on user role.
    Returns different stats for admin, employee, and viewer roles.
    Requires authentication.
    """
    user = request.user

    if user.role == 'admin':
        response_data = {
            'role': 'admin',
            'total_users': User.objects.count(),
            'total_files': ExcelUpload.objects.count(),
            'total_products': Product.objects.count(),
            'total_product_groups': ProductGroup.objects.count(),
            'last_month_group_sales': get_last_month_group_sales(user),
            'latest_users': get_latest_users(),
        }
    elif user.role == 'employee':
        employee_sales = Sale.objects.filter(excel_upload__user=user)
        response_data = {
            'role': 'employee',
            'total_files': ExcelUpload.objects.filter(user=user).count(),
            'total_products': employee_sales.values('product_id').distinct().count(),
            'total_product_groups': ProductGroup.objects.filter(
                products__sale__excel_upload__user=user
            ).distinct().count(),
            'last_month_group_sales': get_last_month_group_sales(user),
        }
    else:  # viewer
        response_data = {
            'role': 'viewer',
            'total_files': ExcelUpload.objects.count(),
            'total_products': Product.objects.count(),
            'total_product_groups': ProductGroup.objects.count(),
            'last_month_group_sales': get_last_month_group_sales(user),
        }

    return Response(response_data, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsAdmin])
def users_list_view(request):
    """
    Get list of all users.
    Admin only.
    """
    users = User.objects.all().values('id', 'email', 'first_name', 'last_name', 'role', 'is_active')
    return Response({
        'users': list(users)
    }, status=status.HTTP_200_OK)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated, IsAdmin])
def user_detail_view(request, user_id):
    """
    Get, update, or delete a specific user.
    Admin only.
    """
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {'error': 'User not found'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    if request.method == 'GET':
        return Response({
            'user': {
                'id': user.id,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'role': user.role,
                'is_active': user.is_active,
            }
        }, status=status.HTTP_200_OK)
    
    elif request.method == 'PUT':
        # Get current values
        old_email = user.email
        new_email = request.data.get('email', user.email)
        new_first_name = request.data.get('first_name', user.first_name)
        new_last_name = request.data.get('last_name', user.last_name)
        new_role = request.data.get('role', user.role)
        new_is_active = request.data.get('is_active', user.is_active)
        
        # Check if email is being changed
        email_changed = new_email != old_email
        
        # Update user
        user.email = new_email
        user.first_name = new_first_name
        user.last_name = new_last_name
        user.role = new_role
        user.is_active = new_is_active
        
        # Update password if provided
        if 'password' in request.data and request.data['password']:
            user.set_password(request.data['password'])
        
        user.save()
        
        # If email changed, send welcome email with new password
        if email_changed:
            new_password = generate_secure_password()
            user.set_password(new_password)
            user.save()
            
            email_error = None
            try:
                send_welcome_email(new_first_name, new_last_name, new_email, new_password)
            except Exception as e:
                email_error = str(e)
                print(f"Failed to send welcome email to {new_email}: {email_error}")
        
        response_data = {
            'message': 'User updated successfully',
            'user': {
                'id': user.id,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'role': user.role,
            }
        }
        
        if email_changed and email_error:
            response_data['warning'] = f"Email sending failed: {email_error}"
        
        return Response(response_data, status=status.HTTP_200_OK)
    
    elif request.method == 'DELETE':
        # Prevent deleting own account
        if user.id == request.user.id:
            return Response(
                {'error': 'Cannot delete your own account'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        user.delete()
        return Response({
            'message': 'User deleted successfully'
        }, status=status.HTTP_200_OK)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def login_view(request):
    """
    Custom login view that accepts email and password instead of username and password.
    Returns JWT tokens (access and refresh).
    """
    import logging
    logger = logging.getLogger(__name__)
    
    email = request.data.get('email', '').strip()
    password = request.data.get('password', '')
    if password is None:
        password = ''
    
    print(f"\n=== LOGIN ATTEMPT ===")
    print(f"Email received: '{email}' (length: {len(email)})")
    print(f"Password received: {'*' * len(password) if password else 'EMPTY'} (length: {len(password)})")
    
    # Validate that both email and password are provided
    if not email or not password:
        print("ERROR: Email or password is empty")
        return Response(
            {'error': 'Email and password are required'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    # Convert email to lowercase for case-insensitive matching
    email_lower = email.lower()
    print(f"Searching for user with email: {email_lower}")
    
    # Try to find user by email (case-insensitive)
    user = User.objects.filter(email__iexact=email).first()
    if user is None:
        print(f"Not found by email, trying by username...")
        user = User.objects.filter(username__iexact=email).first()

    if user is None:
        print(f"ERROR: User not found with email/username: {email_lower}")
        logger.warning(f"Login attempt with non-existent email: {email_lower}")
        return Response(
            {'error': 'Invalid email or password'},
            status=status.HTTP_401_UNAUTHORIZED
        )
    
    print(f"User found: {user.username} (id: {user.id}, is_active: {user.is_active})")
    
    # Check if password is correct
    print(f"Checking password...")
    if not user.check_password(password):
        print(f"ERROR: Password check failed for user: {email_lower}")
        logger.warning(f"Login attempt with incorrect password for user: {email_lower}")
        return Response(
            {'error': 'Invalid email or password'},
            status=status.HTTP_401_UNAUTHORIZED
        )
    
    print(f"Password check PASSED")
    
    # Check if user account is active
    if not user.is_active:
        print(f"ERROR: User account is inactive: {email_lower}")
        logger.warning(f"Login attempt with inactive user: {email_lower}")
        return Response(
            {'error': 'User account is inactive'},
            status=status.HTTP_401_UNAUTHORIZED
        )
    
    print(f"SUCCESS: All checks passed. Generating JWT tokens...")
    logger.info(f"Successful login for user: {email_lower}")
    
    # Generate JWT tokens
    refresh = RefreshToken.for_user(user)
    
    print(f"Login successful for: {email_lower}\n")
    
    return Response({
        'access': str(refresh.access_token),
        'refresh': str(refresh),
        'user': {
            'id': user.id,
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'role': user.role,
        }
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def forgot_password_view(request):
    """
    Request a password reset email.
    Public endpoint - does not require authentication.
    Always returns same message for security (no user enumeration).
    """
    email = request.data.get('email', '').strip().lower()

    if not email:
        return Response(
            {'message': 'If this email exists in our system, a reset email has been sent'},
            status=status.HTTP_200_OK
        )

    try:
        user = User.objects.get(email__iexact=email)

        # Generate new password
        new_password = generate_secure_password()

        # Update user password
        user.set_password(new_password)
        user.save()

        # Send reset email
        try:
            send_password_reset_email(
                user.first_name,
                user.last_name,
                user.email,
                new_password
            )
        except Exception as e:
            print(f"Failed to send password reset email to {email}: {e}")

    except User.DoesNotExist:
        pass

    # Always return the same message (security best practice)
    return Response(
        {'message': 'If this email exists in our system, a reset email has been sent'},
        status=status.HTTP_200_OK
    )


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def debug_user_check(request):
    """
    Debug endpoint to check user account status.
    POST with: {"email": "user@example.com", "password": "password"}
    Returns detailed info about user account and password verification.
    """
    email = request.data.get('email', '').strip().lower()
    password = request.data.get('password', '')
    if password is None:
        password = ''
    
    print(f"\n=== DEBUG USER CHECK ===")
    print(f"Email: {email}")
    
    if not email:
        return Response({'error': 'Email is required'}, status=400)
    
    user = User.objects.filter(email__iexact=email).first()
    
    if not user:
        print(f"User not found in database")
        return Response({
            'status': 'not_found',
            'message': f'No user found with email: {email}',
            'all_users': list(User.objects.values_list('email', 'username'))
        })
    
    print(f"User found: {user.username}")
    print(f"  - ID: {user.id}")
    print(f"  - Email: {user.email}")
    print(f"  - Username: {user.username}")
    print(f"  - Is Active: {user.is_active}")
    print(f"  - Role: {user.role}")
    
    password_correct = user.check_password(password) if password else False
    print(f"  - Password Correct: {password_correct}")
    
    return Response({
        'status': 'found',
        'user': {
            'id': user.id,
            'email': user.email,
            'username': user.username,
            'is_active': user.is_active,
            'role': user.role,
            'password_correct': password_correct,
        },
        'message': 'User found' if user.is_active else 'User account is INACTIVE'
    })
