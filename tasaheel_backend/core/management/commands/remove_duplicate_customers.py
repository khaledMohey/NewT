# -*- coding: utf-8 -*-
"""
Remove duplicate customers (same client_name, phone, address).
Keeps one record per group, merges payments and related data.
"""
from django.core.management.base import BaseCommand
from django.db import transaction, connection
from django.db.models import Sum
from core.models import Customer, CustomerPayment


class Command(BaseCommand):
    help = 'Remove duplicate customers with same name, phone, address'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show what would be removed without deleting')

    def handle(self, *args, **options):
        dry_run = options['dry_run']

        with connection.cursor() as c:
            c.execute("""
                SELECT id, client_name, phone, address, total_amount, paid_amount, created_at,
                       COALESCE(TRIM(client_name),'') as n, COALESCE(TRIM(phone),'') as p, COALESCE(TRIM(address),'') as a
                FROM customers
            """)
            rows = c.fetchall()

        from collections import defaultdict
        key_to_rows = defaultdict(list)
        for r in rows:
            key = (r[7], r[8], r[9])  # n,p,a
            key_to_rows[key].append({'id': r[0], 'total': float(r[4] or 0), 'paid': float(r[5] or 0), 'created': r[6]})

        groups = [(k, v) for k, v in key_to_rows.items() if len(v) > 1]
        total_to_remove = sum(len(v) - 1 for _, v in groups)
        self.stdout.write('Found %d duplicate groups, %d records to remove' % (len(groups), total_to_remove))

        if dry_run:
            self.stdout.write('Run without --dry-run to remove duplicates')
            return

        deleted = 0
        for i, (key, dupes) in enumerate(groups):
            dupes.sort(key=lambda x: (x['created'] or '', x['id']))
            keep_id = dupes[0]['id']
            to_del_ids = [d['id'] for d in dupes[1:]]

            with transaction.atomic():
                for did in to_del_ids:
                    CustomerPayment.objects.filter(customer_id=did).update(customer_id=keep_id)
                    try:
                        with connection.cursor() as cur:
                            cur.execute("UPDATE pharmacy_marketing_sale SET customer_id = %s WHERE customer_id = %s", [keep_id, did])
                            cur.execute("UPDATE licensed_warehouse_marketing SET customer_id = %s WHERE customer_id = %s", [keep_id, did])
                    except Exception:
                        pass
                    Customer.objects.filter(id=did).delete()
                    deleted += 1

                sums = CustomerPayment.objects.filter(customer_id=keep_id).aggregate(s=Sum('amount'))
                new_paid = float(sums['s'] or 0)
                max_total = max(d['total'] for d in dupes)
                Customer.objects.filter(id=keep_id).update(paid_amount=new_paid, total_amount=max(max_total, new_paid))

            if (i + 1) % 500 == 0:
                self.stdout.write('  Processed %d groups, removed %d' % (i + 1, deleted))

        self.stdout.write(self.style.SUCCESS('Removed %d duplicate customers' % deleted))
