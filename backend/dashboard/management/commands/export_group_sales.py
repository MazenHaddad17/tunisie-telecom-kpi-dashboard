import csv
import os

from django.conf import settings
from django.core.management.base import BaseCommand

from dashboard.models import Sale


class Command(BaseCommand):
    help = "Export sales data joined with product groups for AI modeling"

    def handle(self, *args, **kwargs):
        output_dir = os.path.join(settings.BASE_DIR, "ai_pipeline", "data")
        os.makedirs(output_dir, exist_ok=True)

        output_file = os.path.join(output_dir, "group_sales.csv")

        sales = (
            Sale.objects
            .select_related("product")
            .prefetch_related("product__groups")
            .order_by("sale_date", "product_id")
        )

        exported_rows = 0
        skipped_rows = 0

        with open(output_file, mode="w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)

            writer.writerow([
                "sale_date",
                "quantity",
                "product_id",
                "product_name",
                "product_group_id",
                "product_group_name",
            ])

            for sale in sales:
                product = sale.product
                product_groups = product.groups.all()

                if not product_groups.exists():
                    skipped_rows += 1
                    continue

                for group in product_groups:
                    writer.writerow([
                        sale.sale_date,
                        sale.quantity,
                        product.id,
                        product.name,
                        group.id,
                        group.name,
                    ])
                    exported_rows += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Export completed: {exported_rows} rows exported to {output_file}"
            )
        )

        if skipped_rows > 0:
            self.stdout.write(
                self.style.WARNING(
                    f"{skipped_rows} sales rows were skipped because their products have no group."
                )
            )