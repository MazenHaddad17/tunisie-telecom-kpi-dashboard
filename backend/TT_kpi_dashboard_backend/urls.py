"""
URL configuration for TT_kpi_dashboard_backend project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from dashboard.views import AIInsightListView
from django.contrib import admin
from django.urls import path
from dashboard.views import (
    login_view, register_view, upload_excel_view, upload_excel_batch_view, history_view, kpi_view, period_kpi_view,
    users_list_view, user_detail_view, create_user_view, forgot_password_view, debug_user_check,
    product_groups_view, product_group_detail_view, products_view, product_detail_view,
    upload_data_view, monthly_goals_view, monthly_goal_detail_view, monthly_goals_batch_view,
    monthly_goals_batch_delete_view, dashboard_stats_view,
    delete_upload_view, export_kpi_view
)

urlpatterns = [
    path('admin/', admin.site.urls),
    path("api/ai-insights/", AIInsightListView.as_view(), name="ai-insights"),
    path('api/login/', login_view, name='login'),
    path('api/debug/check-user/', debug_user_check, name='debug-check-user'),
    path('api/forgot-password/', forgot_password_view, name='forgot-password'),
    path('api/register/', register_view, name='register'),
    path('api/upload/', upload_excel_view, name='upload'),
    path('api/uploads/batch/', upload_excel_batch_view, name='upload-batch'),
    path('api/history/', history_view, name='history'),
    path('api/history/<int:upload_id>/data/', upload_data_view, name='upload-data'),
    path('api/history/<int:upload_id>/delete/', delete_upload_view, name='delete-upload'),
    path('api/kpi/', kpi_view, name='kpi'),
    path('api/kpi/export/', export_kpi_view, name='export-kpi'),
    path('api/period-kpi/', period_kpi_view, name='period-kpi'),
    path('api/users/create/', create_user_view, name='create-user'),
    path('api/users/', users_list_view, name='users-list'),
    path('api/users/<int:user_id>/', user_detail_view, name='user-detail'),
    path('api/product-groups/', product_groups_view, name='product-groups'),
    path('api/product-groups/<int:group_id>/', product_group_detail_view, name='product-group-detail'),
    path('api/products/', products_view, name='products'),
    path('api/products/<int:product_id>/', product_detail_view, name='product-detail'),
    path('api/monthly-goals/', monthly_goals_view, name='monthly-goals'),
    path('api/monthly-goals/<int:goal_id>/', monthly_goal_detail_view, name='monthly-goal-detail'),
    path('api/monthly-goals/batch/', monthly_goals_batch_view, name='monthly-goals-batch'),
    path('api/monthly-goals/batch/delete/', monthly_goals_batch_delete_view, name='monthly-goals-batch-delete'),
    path('api/dashboard/stats/', dashboard_stats_view, name='dashboard-stats'),
]
