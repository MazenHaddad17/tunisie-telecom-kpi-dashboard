from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from .models import User, Product, ProductGroup, Sale, ExcelUpload, KPISnapshot, MonthlyGoal, AIInsight

# Register your models here.

@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    fieldsets = DjangoUserAdmin.fieldsets + (
        ('Role', {'fields': ('role',)}),
    )
    add_fieldsets = DjangoUserAdmin.add_fieldsets + (
        ('User details', {'fields': ('email', 'first_name', 'last_name', 'role')}),
    )
    list_display = ('username', 'email', 'first_name', 'last_name', 'role', 'is_staff', 'is_active')
    search_fields = ('username', 'email', 'first_name', 'last_name')


admin.site.register(Product)
admin.site.register(ProductGroup)
admin.site.register(Sale)
admin.site.register(ExcelUpload)
admin.site.register(KPISnapshot)
admin.site.register(MonthlyGoal)
admin.site.register(AIInsight)
