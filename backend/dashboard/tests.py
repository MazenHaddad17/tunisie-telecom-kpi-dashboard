from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
import pandas as pd
from io import BytesIO

from .models import Product, ProductGroup, ExcelUpload, MonthlyGoal, Sale, AIInsight
from .views import resolve_kpi_period


class LoginTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username='spaced@example.com',
            email='spaced@example.com',
            password=' EdgePass123 ',
            role='viewer',
        )
        self.client = APIClient()

    def test_login_checks_password_exactly_as_submitted(self):
        response = self.client.post(
            reverse('login'),
            {'email': ' SPACED@example.com ', 'password': ' EdgePass123 '},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn('access', response.data)
        self.assertEqual(response.data['user']['email'], self.user.email)

    def test_login_ignores_stale_authorization_header(self):
        self.client.credentials(HTTP_AUTHORIZATION='Bearer stale-or-invalid-token')

        response = self.client.post(
            reverse('login'),
            {'email': 'spaced@example.com', 'password': ' EdgePass123 '},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn('access', response.data)


class ProductGroupDeletionTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username='employee@example.com',
            email='employee@example.com',
            password='testpass123',
            role='employee',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_deleting_group_keeps_products_and_removes_membership(self):
        group = ProductGroup.objects.create(name='Group A')
        product = Product.objects.create(name='Product A')
        product.groups.add(group)

        response = self.client.delete(
            reverse('product-group-detail', args=[group.id])
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['message'], 'Product group deleted successfully')
        self.assertEqual(response.data['detached_products_count'], 1)
        self.assertFalse(ProductGroup.objects.filter(id=group.id).exists())

        product.refresh_from_db()
        self.assertTrue(Product.objects.filter(id=product.id).exists())
        self.assertEqual(product.groups.count(), 0)


class KPIPeriodContractTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username='viewer@example.com',
            email='viewer@example.com',
            password='testpass123',
            role='viewer',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_month_period_resolves_single_calendar_month(self):
        period = resolve_kpi_period('month', 2026, month=2)

        self.assertEqual(period['period_start'].isoformat(), '2026-02-01')
        self.assertEqual(period['period_end'].isoformat(), '2026-02-28')
        self.assertEqual(period['months'], [(2026, 2)])

    def test_quarter_period_requires_q_label(self):
        period = resolve_kpi_period('quarter', 2026, quarter='Q3')

        self.assertEqual(period['period_start'].isoformat(), '2026-07-01')
        self.assertEqual(period['period_end'].isoformat(), '2026-09-30')
        self.assertEqual(period['months'], [(2026, 7), (2026, 8), (2026, 9)])

        with self.assertRaises(ValueError):
            resolve_kpi_period('quarter', 2026, quarter=3)

    def test_period_kpi_rejects_legacy_range_parameters(self):
        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'month', 'start_year': 2026, 'start_month': 1},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('unsupported parameters', response.data['error'])

    def test_period_kpi_accepts_exact_month_parameters(self):
        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'month', 'year': 2026, 'month': 1},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['year'], 2026)
        self.assertEqual(response.data['month'], 1)
        self.assertIsNone(response.data['quarter'])

    def test_period_kpi_includes_display_and_ai_metadata_fields(self):
        group = ProductGroup.objects.create(name='Group A')
        product = Product.objects.create(name='Product A')
        product.groups.add(group)

        upload = ExcelUpload.objects.create(
            user=self.user,
            file=ContentFile(b'dummy', name='dummy.xlsx'),
            file_name='dummy.xlsx',
            period_start='2026-01-01',
            period_end='2026-01-31',
            status='COMPLETED',
        )

        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-01-15',
            quantity=50,
        )

        MonthlyGoal.objects.create(
            product_group=group,
            year=2026,
            month=1,
            goal_quantity=100,
        )

        AIInsight.objects.create(
            product_group=group,
            period_start='2026-01-01',
            period_end='2026-01-31',
            forecast_quantity=125.5,
            last_month_sales=90,
            seasonal_context='Strong opening-of-year demand is expected.',
            performance_status='Stable performance',
            recommendation='Maintain the current strategy and monitor momentum.',
            model_name='Prophet',
            metrics={'MAE': 2.26, 'RMSE': 2.698, 'R2': 0.779},
        )

        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'month', 'year': 2026, 'month': 1},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['kpi_snapshots']), 1)

        snapshot = response.data['kpi_snapshots'][0]
        self.assertEqual(response.data['period_type'], 'month')
        self.assertEqual(snapshot['product_group_name'], 'Group A')
        self.assertEqual(snapshot['product_group'], group.id)
        self.assertEqual(snapshot['period_start'], '2026-01-01')
        self.assertEqual(snapshot['period_end'], '2026-01-31')
        self.assertEqual(snapshot['period_type'], 'month')
        self.assertEqual(snapshot['monthly_goal_sum'], 100)
        self.assertEqual(snapshot['forecast_quantity'], 125.5)
        self.assertEqual(snapshot['performance_status'], 'Stable performance')
        self.assertEqual(snapshot['model_name'], 'Prophet')
        self.assertEqual(snapshot['metrics'], {'MAE': 2.26, 'RMSE': 2.698, 'R2': 0.779})
        self.assertEqual(response.data['display_granularity'], 'daily')
        self.assertEqual(snapshot['display_granularity'], 'daily')
        self.assertEqual(len(snapshot['display_sales']), 31)
        self.assertEqual(
            snapshot['business_insight'],
            {
                'realization_rate': 50.0,
                'realization_rate_display': '50%',
                'status': 'Low Performance',
                'seasonal_context': 'Historically weak period',
                'forecast': 'Low expected sales for next 2 months',
                'recommendation': (
                    'Review commercial actions and consider targeted promotions to support sales performance.'
                ),
            },
        )
        self.assertEqual(
            snapshot['display_sales'][14],
            {
                'label': '2026-01-15',
                'period_start': '2026-01-15',
                'period_end': '2026-01-15',
                'quantity': 50,
            },
        )

    def test_period_kpi_quarter_uses_monthly_display_rows(self):
        group = ProductGroup.objects.create(name='Group B')
        product = Product.objects.create(name='Product B')
        product.groups.add(group)

        upload = ExcelUpload.objects.create(
            user=self.user,
            file=ContentFile(b'dummy', name='quarter.xlsx'),
            file_name='quarter.xlsx',
            period_start='2026-04-01',
            period_end='2026-06-30',
            status='COMPLETED',
        )

        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-04-15',
            quantity=20,
        )
        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-06-15',
            quantity=30,
        )

        for month in (4, 5, 6):
            MonthlyGoal.objects.create(
                product_group=group,
                year=2026,
                month=month,
                goal_quantity=100,
            )

        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'quarter', 'year': 2026, 'quarter': 'Q2'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['display_granularity'], 'monthly')
        self.assertEqual(response.data['days'], ['April 2026', 'May 2026', 'June 2026'])

        snapshot = response.data['kpi_snapshots'][0]
        self.assertEqual(snapshot['display_granularity'], 'monthly')
        self.assertEqual(
            snapshot['display_sales'],
            [
                {
                    'label': 'April 2026',
                    'period_start': '2026-04-01',
                    'period_end': '2026-04-30',
                    'quantity': 20,
                },
                {
                    'label': 'May 2026',
                    'period_start': '2026-05-01',
                    'period_end': '2026-05-31',
                    'quantity': 0,
                },
                {
                    'label': 'June 2026',
                    'period_start': '2026-06-01',
                    'period_end': '2026-06-30',
                    'quantity': 30,
                },
            ],
        )

    def test_period_kpi_q1_low_sales_uses_current_kpi_business_insight(self):
        group = ProductGroup.objects.create(name='Low Q1 Group')
        product = Product.objects.create(name='Low Q1 Product')
        product.groups.add(group)

        upload = ExcelUpload.objects.create(
            user=self.user,
            file=ContentFile(b'dummy', name='low-q1.xlsx'),
            file_name='low-q1.xlsx',
            period_start='2026-01-01',
            period_end='2026-03-31',
            status='COMPLETED',
        )

        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-01-15',
            quantity=105,
        )
        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-02-15',
            quantity=96,
        )
        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-03-15',
            quantity=100,
        )

        for month, goal in ((1, 323), (2, 323), (3, 324)):
            MonthlyGoal.objects.create(
                product_group=group,
                year=2026,
                month=month,
                goal_quantity=goal,
            )

        AIInsight.objects.create(
            product_group=group,
            period_start='2026-01-01',
            period_end='2026-01-31',
            forecast_quantity=1054.54,
            last_month_sales=1133,
            seasonal_context='Sales are expected to be influenced by end-of-year patterns.',
            performance_status='Stable performance',
            recommendation='Maintain the current strategy.',
            model_name='Prophet',
            metrics={'MAE': 2.26},
        )

        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'quarter', 'year': 2026, 'quarter': 'Q1'},
            format='json',
        )

        self.assertEqual(response.status_code, 200)

        snapshot = response.data['kpi_snapshots'][0]
        self.assertEqual(snapshot['total_sales'], 301)
        self.assertEqual(snapshot['monthly_goal_sum'], 970)
        self.assertEqual(
            snapshot['display_sales'],
            [
                {
                    'label': 'January 2026',
                    'period_start': '2026-01-01',
                    'period_end': '2026-01-31',
                    'quantity': 105,
                },
                {
                    'label': 'February 2026',
                    'period_start': '2026-02-01',
                    'period_end': '2026-02-28',
                    'quantity': 96,
                },
                {
                    'label': 'March 2026',
                    'period_start': '2026-03-01',
                    'period_end': '2026-03-31',
                    'quantity': 100,
                },
            ],
        )
        self.assertEqual(
            snapshot['business_insight'],
            {
                'realization_rate': 31.0,
                'realization_rate_display': '31%',
                'status': 'Low Performance',
                'seasonal_context': 'Historically weak period',
                'forecast': 'Low expected sales for next 2 months',
                'recommendation': (
                    'Review commercial actions and consider targeted promotions to support sales performance.'
                ),
            },
        )

    def test_period_kpi_year_uses_monthly_display_rows(self):
        group = ProductGroup.objects.create(name='Group C')
        product = Product.objects.create(name='Product C')
        product.groups.add(group)

        upload = ExcelUpload.objects.create(
            user=self.user,
            file=ContentFile(b'dummy', name='year.xlsx'),
            file_name='year.xlsx',
            period_start='2026-01-01',
            period_end='2026-12-31',
            status='COMPLETED',
        )

        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-01-10',
            quantity=10,
        )
        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-12-20',
            quantity=40,
        )

        for month in range(1, 13):
            MonthlyGoal.objects.create(
                product_group=group,
                year=2026,
                month=month,
                goal_quantity=100,
            )

        response = self.client.post(
            reverse('period-kpi'),
            {'mode': 'year', 'year': 2026},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['display_granularity'], 'monthly')
        self.assertEqual(len(response.data['days']), 12)

        snapshot = response.data['kpi_snapshots'][0]
        self.assertEqual(snapshot['display_granularity'], 'monthly')
        self.assertEqual(snapshot['display_sales'][0]['label'], 'January 2026')
        self.assertEqual(snapshot['display_sales'][0]['quantity'], 10)
        self.assertEqual(snapshot['display_sales'][-1]['label'], 'December 2026')
        self.assertEqual(snapshot['display_sales'][-1]['quantity'], 40)

    def test_kpi_export_includes_ai_context_without_model_metrics(self):
        from openpyxl import load_workbook

        group = ProductGroup.objects.create(name='Export Group')
        product = Product.objects.create(name='Export Product')
        product.groups.add(group)

        upload = ExcelUpload.objects.create(
            user=self.user,
            file=ContentFile(b'dummy', name='export.xlsx'),
            file_name='export.xlsx',
            period_start='2026-04-01',
            period_end='2026-06-30',
            status='COMPLETED',
        )

        Sale.objects.create(
            excel_upload=upload,
            product=product,
            sale_date='2026-04-15',
            quantity=20,
        )

        for month in (4, 5, 6):
            MonthlyGoal.objects.create(
                product_group=group,
                year=2026,
                month=month,
                goal_quantity=100,
            )

        AIInsight.objects.create(
            product_group=group,
            period_start='2026-01-01',
            period_end='2026-01-31',
            forecast_quantity=1054.54,
            last_month_sales=1133,
            seasonal_context='Quarter forecast is influenced by seasonal demand.',
            performance_status='Stable performance',
            recommendation='Maintain the current strategy.',
            model_name='Prophet',
            metrics={'MAE': 2.26, 'RMSE': 2.698, 'R2': 0.779},
        )

        response = self.client.get(
            reverse('export-kpi'),
            {'mode': 'quarter', 'year': 2026, 'quarter': 'Q2'},
        )

        self.assertEqual(response.status_code, 200)

        workbook_bytes = b''.join(response.streaming_content)
        workbook = load_workbook(BytesIO(workbook_bytes))
        worksheet = workbook.active
        headers = [cell.value for cell in worksheet[1]]

        self.assertEqual(
            headers,
            [
                'Product Group',
                'April 2026',
                'May 2026',
                'June 2026',
                'Total Sales',
                'Goal',
                'Realization Rate',
                'Status',
                'Seasonal Context',
                'Forecast',
                'Recommendation',
            ],
        )
        self.assertNotIn('Model', headers)
        self.assertNotIn('MAE', headers)
        self.assertNotIn('RMSE', headers)
        self.assertNotIn('R2', headers)

        row = [cell.value for cell in worksheet[2]]
        self.assertEqual(row[0], 'Export Group')
        self.assertEqual(row[1:4], [20, None, None])
        self.assertEqual(row[4:7], [20, 300, '6.7%'])
        self.assertEqual(row[7], 'Low Performance')
        self.assertEqual(row[8], 'Summer low-demand period')
        self.assertEqual(row[9], 'Low expected sales for next 2 months')
        self.assertEqual(
            row[10],
            'Review commercial actions and consider targeted promotions to support sales performance.',
        )

    def test_ai_insights_endpoint_returns_serialized_json(self):
        group = ProductGroup.objects.create(name='Group D')
        insight = AIInsight.objects.create(
            product_group=group,
            period_start='2026-01-01',
            period_end='2026-01-31',
            forecast_quantity=1054.54,
            last_month_sales=1133,
            seasonal_context='Sales are expected to be influenced by beginning-of-year demand.',
            performance_status='Stable performance',
            recommendation='Maintain the current strategy and continue monitoring sales evolution.',
            model_name='Prophet',
            metrics={'MAE': 2.26, 'RMSE': 2.698, 'R2': 0.779},
        )

        response = self.client.get(reverse('ai-insights'))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(
            response.data[0],
            {
                'id': insight.id,
                'product_group': group.id,
                'product_group_name': 'Group D',
                'period_start': '2026-01-01',
                'period_end': '2026-01-31',
                'forecast_quantity': 1054.54,
                'last_month_sales': 1133,
                'seasonal_context': 'Sales are expected to be influenced by beginning-of-year demand.',
                'performance_status': 'Stable performance',
                'recommendation': 'Maintain the current strategy and continue monitoring sales evolution.',
                'model_name': 'Prophet',
                'metrics': {'MAE': 2.26, 'RMSE': 2.698, 'R2': 0.779},
                'updated_at': insight.updated_at.isoformat(),
            },
        )


class MonthlyGoalsBatchTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username='employee-batch@example.com',
            email='employee-batch@example.com',
            password='testpass123',
            role='employee',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_batch_goal_create_update_and_row_errors(self):
        group = ProductGroup.objects.create(name='Batch Group')
        existing_goal = MonthlyGoal.objects.create(
            product_group=group,
            year=2026,
            month=3,
            goal_quantity=100,
        )

        response = self.client.post(
            reverse('monthly-goals-batch'),
            {
                'goals': [
                    {
                        'product_group': group.id,
                        'year': 2026,
                        'month': 3,
                        'goal_quantity': 900,
                    },
                    {
                        'product_group': group.id,
                        'year': 2026,
                        'month': 4,
                        'goal_quantity': 950,
                    },
                    {
                        'product_group': group.id,
                        'year': 2026,
                        'month': 13,
                        'goal_quantity': 100,
                    },
                    {
                        'product_group': group.id,
                        'year': 2026,
                        'month': 5,
                        'goal_quantity': 0,
                    },
                ],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total'], 4)
        self.assertEqual(response.data['created'], 1)
        self.assertEqual(response.data['updated'], 1)
        self.assertEqual(response.data['failed'], 2)

        existing_goal.refresh_from_db()
        self.assertEqual(existing_goal.goal_quantity, 900)
        self.assertTrue(
            MonthlyGoal.objects.filter(
                product_group=group,
                year=2026,
                month=4,
                goal_quantity=950,
            ).exists()
        )
        self.assertEqual(response.data['results'][0]['status'], 'UPDATED')
        self.assertEqual(response.data['results'][1]['status'], 'CREATED')
        self.assertEqual(response.data['results'][2]['status'], 'FAILED')
        self.assertEqual(response.data['results'][3]['status'], 'FAILED')

    def test_batch_goal_delete_accepts_json_post_body(self):
        group = ProductGroup.objects.create(name='Delete Batch Group')
        goals = [
            MonthlyGoal.objects.create(
                product_group=group,
                year=2026,
                month=month,
                goal_quantity=100,
            )
            for month in (1, 2, 3)
        ]

        response = self.client.post(
            reverse('monthly-goals-batch-delete'),
            {'goal_ids': [goal.id for goal in goals]},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['deleted'], 3)
        self.assertEqual(response.data['failed'], 0)
        self.assertEqual(MonthlyGoal.objects.count(), 0)


class DashboardStatsTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.admin = user_model.objects.create_user(
            username='admin@example.com',
            email='admin@example.com',
            password='testpass123',
            role='admin',
        )
        self.employee = user_model.objects.create_user(
            username='employee-stats@example.com',
            email='employee-stats@example.com',
            password='testpass123',
            role='employee',
        )
        self.viewer = user_model.objects.create_user(
            username='viewer-stats@example.com',
            email='viewer-stats@example.com',
            password='testpass123',
            role='viewer',
        )

        employee_group = ProductGroup.objects.create(name='Employee Group')
        other_group = ProductGroup.objects.create(name='Other Group')
        employee_product = Product.objects.create(name='Employee Product')
        other_product = Product.objects.create(name='Other Product')
        employee_product.groups.add(employee_group)
        other_product.groups.add(other_group)

        employee_upload = ExcelUpload.objects.create(
            user=self.employee,
            file=ContentFile(b'dummy', name='employee.xlsx'),
            file_name='employee.xlsx',
            period_start='2026-01-01',
            period_end='2026-01-31',
            status='COMPLETED',
        )
        other_upload = ExcelUpload.objects.create(
            user=self.admin,
            file=ContentFile(b'dummy', name='admin.xlsx'),
            file_name='admin.xlsx',
            period_start='2026-01-01',
            period_end='2026-01-31',
            status='COMPLETED',
        )
        Sale.objects.create(
            excel_upload=employee_upload,
            product=employee_product,
            sale_date='2026-01-15',
            quantity=10,
        )
        Sale.objects.create(
            excel_upload=other_upload,
            product=other_product,
            sale_date='2026-01-15',
            quantity=20,
        )

    def test_dashboard_stats_are_role_scoped(self):
        self.client = APIClient()

        self.client.force_authenticate(user=self.admin)
        admin_response = self.client.get(reverse('dashboard-stats'))
        self.assertEqual(admin_response.status_code, 200)
        self.assertEqual(admin_response.data['role'], 'admin')
        self.assertEqual(admin_response.data['total_users'], 3)
        self.assertEqual(admin_response.data['total_files'], 2)
        self.assertEqual(admin_response.data['total_products'], 2)
        self.assertEqual(admin_response.data['total_product_groups'], 2)

        self.client.force_authenticate(user=self.employee)
        employee_response = self.client.get(reverse('dashboard-stats'))
        self.assertEqual(employee_response.status_code, 200)
        self.assertEqual(employee_response.data['role'], 'employee')
        self.assertNotIn('total_users', employee_response.data)
        self.assertEqual(employee_response.data['total_files'], 1)
        self.assertEqual(employee_response.data['total_products'], 1)
        self.assertEqual(employee_response.data['total_product_groups'], 1)

        self.client.force_authenticate(user=self.viewer)
        viewer_response = self.client.get(reverse('dashboard-stats'))
        self.assertEqual(viewer_response.status_code, 200)
        self.assertEqual(viewer_response.data['role'], 'viewer')
        self.assertNotIn('total_users', viewer_response.data)
        self.assertEqual(viewer_response.data['total_files'], 2)
        self.assertEqual(viewer_response.data['total_products'], 2)
        self.assertEqual(viewer_response.data['total_product_groups'], 2)


class ExcelBatchUploadTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username='employee2@example.com',
            email='employee2@example.com',
            password='testpass123',
            role='employee',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def create_excel_file(self, rows, file_name):
        buffer = BytesIO()
        df = pd.DataFrame(rows)
        with pd.ExcelWriter(buffer, engine='openpyxl') as writer:
            df.to_excel(writer, index=False, header=False)
        buffer.seek(0)
        return SimpleUploadedFile(
            file_name,
            buffer.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )

    def test_batch_upload_multiple_files_with_skip_and_failure(self):
        product = Product.objects.create(name='Product A')

        valid_rows = [
            ['01/01/2026 - 31/01/2026'],
            ['Product', '01/01/2026', '02/01/2026', 'Total'],
            ['Product A', 5, 10, 15],
        ]
        invalid_rows = [
            ['invalid period'],
            ['Product', '01/01/2026', '02/01/2026', 'Total'],
            ['Product A', 5, 10, 15],
        ]

        valid_file = self.create_excel_file(valid_rows, 'report1.xlsx')
        invalid_file = self.create_excel_file(invalid_rows, 'bad_period.xlsx')
        duplicate_file = self.create_excel_file(valid_rows, 'report1.xlsx')

        response = self.client.post(
            reverse('upload-batch'),
            {'files': [valid_file, invalid_file, duplicate_file]},
            format='multipart',
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total_files'], 3)
        self.assertEqual(response.data['successful_uploads'], 1)
        self.assertEqual(response.data['failed_uploads'], 1)
        self.assertEqual(response.data['skipped_uploads'], 1)
        self.assertEqual(len(response.data['results']), 3)

        completed_results = [r for r in response.data['results'] if r['status'] == 'COMPLETED']
        failed_results = [r for r in response.data['results'] if r['status'] == 'FAILED']
        skipped_results = [r for r in response.data['results'] if r['status'] == 'SKIPPED']

        self.assertEqual(len(completed_results), 1)
        self.assertEqual(len(failed_results), 1)
        self.assertEqual(len(skipped_results), 1)
        self.assertTrue(completed_results[0]['upload_id'] > 0)
        self.assertTrue(skipped_results[0]['error'])

        self.assertEqual(ExcelUpload.objects.filter(user=self.user).count(), 1)
        self.assertEqual(Sale.objects.filter(excel_upload__user=self.user).count(), 2)
