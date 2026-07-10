from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models

# ExcelUpload
class ExcelUpload(models.Model):
    STATUS_CHOICES = [
        ('PROCESSING', 'Processing'),
        ('COMPLETED', 'Completed'),
        ('FAILED', 'Failed'),
        ('SKIPPED', 'Skipped'),
    ]
    
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    file = models.FileField(upload_to='excel_files/')
    file_name = models.CharField(max_length=255)
    file_size = models.PositiveBigIntegerField(default=0)
    upload_date = models.DateTimeField(auto_now_add=True)
    period_start = models.DateField()
    period_end = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="PROCESSING")



# ProductGroup
class ProductGroup(models.Model):
    name = models.CharField(max_length=100)
    normalized_name = models.CharField(max_length=100, unique=True)

    def save(self, *args, **kwargs):
        self.normalized_name = self._normalize_name(self.name)
        super().save(*args, **kwargs)

    @staticmethod
    def _normalize_name(name):
        import re
        return re.sub(r'\s+', ' ', name.strip().lower())

    def __str__(self):
        return self.name


# Product
class Product(models.Model):
    name = models.CharField(max_length=100)
    normalized_name = models.CharField(max_length=100, unique=True)
    groups = models.ManyToManyField(ProductGroup, blank=True, related_name='products')

    def save(self, *args, **kwargs):
        self.normalized_name = self._normalize_name(self.name)
        super().save(*args, **kwargs)

    @staticmethod
    def _normalize_name(name):
        import re
        return re.sub(r'\s+', ' ', name.strip().lower())

    def __str__(self):
        return self.name


# Sale
class Sale(models.Model):
    excel_upload = models.ForeignKey(ExcelUpload, on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    sale_date = models.DateField()
    quantity = models.IntegerField()


# MonthlyGoal
class MonthlyGoal(models.Model):
    product_group = models.ForeignKey(ProductGroup, on_delete=models.CASCADE)
    year = models.IntegerField()
    month = models.IntegerField()  # 1-12
    goal_quantity = models.IntegerField()

    class Meta:
        unique_together = ['product_group', 'year', 'month']

    def __str__(self):
        return f"{self.product_group.name} - {self.year}-{self.month:02d}: {self.goal_quantity}"



# KPISnapshot
class KPISnapshot(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    period_start = models.DateField()
    period_end = models.DateField()
    product_group = models.ForeignKey(ProductGroup, on_delete=models.CASCADE)
    total_sales = models.IntegerField()
    monthly_goal_sum = models.IntegerField()
    realization_rate = models.FloatField()
    daily_sales = models.JSONField()  # Maps dates to quantities

    class Meta:
        indexes = [
            models.Index(fields=['period_start', 'period_end']),
        ]

    def __str__(self):
        return f"KPI {self.product_group.name} {self.period_start} to {self.period_end}"

class AIInsight(models.Model):
    product_group = models.ForeignKey(
        ProductGroup,
        on_delete=models.CASCADE,
        related_name="ai_insights"
    )

    period_start = models.DateField(null=True, blank=True)
    period_end = models.DateField(null=True, blank=True)

    forecast_quantity = models.FloatField(null=True, blank=True)
    last_month_sales = models.IntegerField(null=True, blank=True)

    seasonal_context = models.TextField(blank=True, default="")
    performance_status = models.CharField(max_length=50, blank=True, default="")
    recommendation = models.TextField(blank=True, default="")

    model_name = models.CharField(max_length=50, default="Prophet")
    metrics = models.JSONField(default=dict)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ["product_group", "period_start", "period_end"]

    def __str__(self):
        return f"{self.product_group.name} - {self.period_start} to {self.period_end}"


class User(AbstractUser):
    ROLE_CHOICES = (
        ('admin', 'Admin'),
        ('employee', 'Employee'),
        ('viewer', 'Viewer'),
    )

    email = models.EmailField(unique=True)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='viewer')

    def save(self, *args, **kwargs):
        if self.email:
            # Normalize email to lowercase
            self.email = self.email.lower().strip()
            self.username = self.email
        super().save(*args, **kwargs)

