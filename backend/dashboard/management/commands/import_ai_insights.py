import csv
import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.utils.dateparse import parse_date

from dashboard.models import ProductGroup, AIInsight


class Command(BaseCommand):
    help = "Import AI insights from ai_insights.csv into the database"

    def add_arguments(self, parser):
        parser.add_argument(
            "csv_path",
            type=str,
            help="Path to ai_insights.csv"
        )

    def handle(self, *args, **options):
        csv_path = Path(options["csv_path"])

        if not csv_path.exists():
            raise CommandError(f"File not found: {csv_path}")

        created_count = 0
        updated_count = 0
        failed_count = 0

        with open(csv_path, newline="", encoding="utf-8") as file:
            reader = csv.DictReader(file)

            for row in reader:
                try:
                    product_group_id = int(row["product_group_id"])

                    product_group = ProductGroup.objects.get(id=product_group_id)

                    period_start = parse_date(row["period_start"])
                    period_end = parse_date(row["period_end"])

                    metrics_raw = row.get("metrics", "{}")

                    try:
                        metrics = json.loads(metrics_raw)
                    except json.JSONDecodeError:
                        metrics = {}

                    insight, created = AIInsight.objects.update_or_create(
                        product_group=product_group,
                        period_start=period_start,
                        period_end=period_end,
                        defaults={
                            "forecast_quantity": float(row["forecast_quantity"]),
                            "last_month_sales": int(float(row["last_month_sales"])),
                            "seasonal_context": row["seasonal_context"],
                            "performance_status": row["performance_status"],
                            "recommendation": row["recommendation"],
                            "model_name": row.get("model_name", "Prophet"),
                            "metrics": metrics,
                        }
                    )

                    if created:
                        created_count += 1
                    else:
                        updated_count += 1

                except Exception as e:
                    failed_count += 1
                    self.stdout.write(
                        self.style.ERROR(f"Failed row: {row} | Error: {e}")
                    )

        self.stdout.write(
            self.style.SUCCESS(
                f"Import completed. Created: {created_count}, Updated: {updated_count}, Failed: {failed_count}"
            )
        )