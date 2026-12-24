"""
Trace a finance request: index, payments, treasury, source record.
Run:
  python manage.py diagnose_finance_request --title "ترخيص مخازن"
  python manage.py diagnose_finance_request --price 20000 --paid 15000
  python manage.py diagnose_finance_request --request-id <uuid>
"""
import json
import re

from django.core.management.base import BaseCommand
from django.db.models import Q

from core.models import (
    FinancePaymentTransaction,
    FinanceRequestIndex,
    PendingTreasuryRequest,
    PharmacyLicense,
    TreasuryTransaction,
)
from core.views import (
    _finance_index_paid_from_approved_payments,
    _is_record_cancelled,
    _parse_finance_link_from_treasury_notes,
    _sync_finance_index,
)


def _fmt_money(v):
    try:
        return f'{float(v):,.2f}'
    except (TypeError, ValueError):
        return str(v)


def _row_cancelled(rec):
    return _is_record_cancelled(rec)


class Command(BaseCommand):
    help = 'Diagnose a finance request and its treasury/payment links'

    def add_arguments(self, parser):
        parser.add_argument('--title', type=str, default='', help='Search finance_request_index.title (icontains)')
        parser.add_argument('--request-id', type=str, default='', help='Source request UUID')
        parser.add_argument('--module-key', type=str, default='', help='e.g. pharmacy_licenses')
        parser.add_argument('--price', type=float, default=None, help='Expected price (approx)')
        parser.add_argument('--paid', type=float, default=None, help='Expected paid_amount (approx)')
        parser.add_argument('--resync', action='store_true', help='Run _sync_finance_index before search')

    def handle(self, *args, **options):
        if options['resync']:
            self.stdout.write('Running _sync_finance_index...')
            _sync_finance_index()

        qs = FinanceRequestIndex.objects.exclude(module_key='customers').order_by('-updated_at')
        if options['module_key']:
            qs = qs.filter(module_key=options['module_key'])
        if options['request_id']:
            qs = qs.filter(request_id=options['request_id'])
        if options['title']:
            qs = qs.filter(title__icontains=options['title'])
        if options['price'] is not None:
            p = float(options['price'])
            qs = qs.filter(price__gte=p - 0.01, price__lte=p + 0.01)
        if options['paid'] is not None:
            p = float(options['paid'])
            qs = qs.filter(paid_amount__gte=p - 0.01, paid_amount__lte=p + 0.01)

        rows = list(qs[:20])
        if not rows:
            self.stdout.write(self.style.WARNING('No matching finance_request_index rows.'))
            self._search_orphans(options)
            return

        self.stdout.write(self.style.SUCCESS(f'Found {len(rows)} finance index row(s) (showing up to 20):\n'))
        for idx in rows:
            self._print_request(idx)

    def _search_orphans(self, options):
        """Fallback: pharmacy_licenses with matching amounts."""
        if options['price'] is None and not options['title']:
            return
        pl_qs = PharmacyLicense.objects.all()
        if options['title']:
            pl_qs = pl_qs.filter(
                Q(license_type__icontains=options['title']) | Q(client_name__icontains=options['title'])
            )
        if options['price'] is not None:
            p = float(options['price'])
            pl_qs = pl_qs.filter(
                Q(service_value__gte=p - 0.01, service_value__lte=p + 0.01)
                | Q(net_amount__gte=p - 0.01, net_amount__lte=p + 0.01)
            )
        pl_rows = list(pl_qs[:10])
        if not pl_rows:
            return
        self.stdout.write('\nNo index match — checking pharmacy_licenses source:')
        for rec in pl_rows:
            self.stdout.write(
                f'  id={rec.id} type={rec.license_type!r} gross={rec.service_value} '
                f'net={rec.net_amount} amount_paid={rec.amount_paid}'
            )

    def _print_request(self, idx):
        mk = idx.module_key
        rid = str(idx.request_id)
        cancelled = _row_cancelled(idx)
        self.stdout.write('=' * 72)
        self.stdout.write(f'INDEX id={idx.id}')
        self.stdout.write(f'  module_key={mk}  request_id={rid}')
        self.stdout.write(f'  title={idx.title!r}  customer={idx.customer_name!r}')
        self.stdout.write(
            f'  price={_fmt_money(idx.price)}  paid={_fmt_money(idx.paid_amount)}  '
            f'remaining={_fmt_money(idx.remaining_amount)}  status={idx.status}'
            + ('  [CANCELLED]' if cancelled else '')
        )
        self.stdout.write(f'  branch={idx.branch!r}  updated={idx.updated_at}')

        ep = idx.extra_payload
        if ep:
            try:
                obj = json.loads(ep) if isinstance(ep, str) else ep
                self.stdout.write(f'  extra_payload: {json.dumps(obj, ensure_ascii=False)}')
            except Exception:
                self.stdout.write(f'  extra_payload: {ep!r}')

        if mk in ('pharmacy_licenses', 'pharmacy_license', 'legal_consultation'):
            canon = 'pharmacy_licenses' if 'pharmacy' in mk else mk
            recomputed = _finance_index_paid_from_approved_payments(canon, rid)
            self.stdout.write(f'  recomputed_paid_from_payments={_fmt_money(recomputed)}')

        # Source record
        if mk in ('pharmacy_licenses', 'pharmacy_license'):
            src = PharmacyLicense.objects.filter(id=rid).first()
            if src:
                self.stdout.write(
                    f'  SOURCE pharmacy_licenses: license_type={src.license_type!r} '
                    f'service_value={src.service_value} net={src.net_amount} amount_paid={src.amount_paid}'
                )
            else:
                self.stdout.write(self.style.WARNING('  SOURCE pharmacy_licenses: NOT FOUND (deleted?)'))

        # Payments
        pay_keys = [mk]
        if mk == 'pharmacy_licenses':
            pay_keys.append('pharmacy_license')
        elif mk == 'pharmacy_license':
            pay_keys.append('pharmacy_licenses')
        payments = FinancePaymentTransaction.objects.filter(
            request_id=rid, module_key__in=pay_keys
        ).order_by('created_at')
        self.stdout.write(f'\n  PAYMENTS ({payments.count()}):')
        active_sum = 0.0
        for pay in payments:
            c = _row_cancelled(pay)
            amt = float(pay.amount or 0)
            if not c:
                active_sum += amt
            self.stdout.write(
                f'    id={pay.id} amount={_fmt_money(pay.amount)} date={pay.payment_date} '
                f'method={pay.method!r} status={pay.status!r}'
                + (' [CANCELLED]' if c else ' [ACTIVE]')
            )
        self.stdout.write(f'    active_sum={_fmt_money(active_sum)}')

        # Treasury linked by notes
        link_re = re.compile(
            r'(pharmacy_license|pharmacy_licenses|legal_consultation|office_service)/'
            + re.escape(rid),
            re.I,
        )
        treasury = list(TreasuryTransaction.objects.order_by('-created_at'))
        linked = []
        for tx in treasury:
            note = tx.notes or ''
            if link_re.search(note) or rid in note:
                linked.append(tx)
        self.stdout.write(f'\n  TREASURY linked ({len(linked)}):')
        if not linked:
            self.stdout.write('    (none found by request_id in notes)')
        for tx in linked[:30]:
            c = _row_cancelled(tx)
            mk_note, rid_note = _parse_finance_link_from_treasury_notes(tx.notes or '')
            self.stdout.write(
                f'    id={tx.id} type={tx.transaction_type} amount={_fmt_money(tx.amount)} '
                f'date={tx.transaction_date} method={tx.payment_method!r} '
                f'category={tx.category!r} status={tx.status!r}'
                + (' [CANCELLED]' if c else ' [ACTIVE]')
            )
            self.stdout.write(f'      notes={tx.notes!r}')
            if mk_note:
                self.stdout.write(f'      parsed_link={mk_note}/{rid_note}')

        # Pending treasury
        pending = PendingTreasuryRequest.objects.filter(
            Q(linked_request_id=rid) | Q(notes__icontains=rid)
        ).order_by('-created_at')
        if pending.exists():
            self.stdout.write(f'\n  PENDING TREASURY ({pending.count()}):')
            for p in pending[:10]:
                self.stdout.write(
                    f'    id={p.id} type={p.type} amount={_fmt_money(p.amount)} '
                    f'status={getattr(p, "status", "")!r} notes={p.notes!r}'
                )

        # Diagnosis
        self.stdout.write('\n  DIAGNOSIS:')
        active_treasury_deposits = [
            t for t in linked
            if (t.transaction_type or '') == 'deposit' and not _row_cancelled(t) and float(t.amount or 0) > 0.001
        ]
        active_payments = [
            p for p in payments if not _row_cancelled(p) and float(p.amount or 0) > 0.001
        ]
        if active_payments and not active_treasury_deposits:
            self.stdout.write(self.style.WARNING(
                '    -> سداد نشط في الماليات بدون إيداع خزنة نشط (إما حُذف/أُلغي من الخزنة، أو لم يُعتمد أصلاً).'
            ))
        elif not active_payments and float(idx.paid_amount or 0) > 0.001:
            self.stdout.write(self.style.WARNING(
                '    -> المدفوع في الفهرس > 0 لكن لا سجلات سداد نشطة (تناقض — جرّب --resync).'
            ))
        elif active_treasury_deposits:
            self.stdout.write(self.style.SUCCESS(
                f'    -> {len(active_treasury_deposits)} إيداع خزنة نشط مرتبط.'
            ))
        if mk in ('pharmacy_licenses', 'pharmacy_license') and PharmacyLicense.objects.filter(id=rid).exists():
            self.stdout.write(
                '    -> طلب ترخيص ما زال في pharmacy_licenses؛ الفهرس يُعاد بناؤه من المصدر ولا يُحذف تلقائياً عند إلغاء الخزنة.'
            )
        self.stdout.write('')
