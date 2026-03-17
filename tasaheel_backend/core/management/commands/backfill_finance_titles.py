import json
from django.core.management.base import BaseCommand
from core.models import FinanceRequestIndex, PharmacyLicense, LegalConsultation


def _safe_json(raw):
    if not raw:
        return {}
    try:
        if isinstance(raw, dict):
            return raw
        return json.loads(raw)
    except Exception:
        return {}


def _derive_pharmacy_license_title(rec: PharmacyLicense):
    lt = (rec.license_type or '').strip()
    if not lt:
        return 'ترخيص'

    # Normalize transfer naming (old records may have generic title)
    if lt == 'نقل ملكية':
        ld = _safe_json(rec.location_data)
        kind = (ld.get('transfer_kind') or '').strip()
        if kind == 'مخزن':
            return 'نقل الملكية - مخزن'
        return 'نقل الملكية - صيدلية'

    # Engineering drawing variations (keep it clean)
    if lt.startswith('تعديل رسم هندسي'):
        return 'تعديل رسم هندسي'

    # Renewal stays as-is
    if lt == 'تجديد مدة سريان مخزن':
        return 'تجديد مدة سريان مخزن'

    return lt


def _derive_legal_consultation_title(rec: LegalConsultation):
    ct = (rec.consultation_type or '').strip()
    mapping = {
        'minutes-violations': 'محاضر ومخالفات',
        'legal-consultations-form': 'استشارات قانونية',
        'syndicate-problems': 'مشاكل نقابة',
        'company-formation': 'تأسيس شركات',
        'company_formation': 'تأسيس شركات',
    }
    label = mapping.get(ct) or 'استشارات قانونية'
    return f'استشارات قانونية - {label}'


class Command(BaseCommand):
    help = 'Backfill finance_request_index.title based on source records (pharmacy_licenses/legal_consultations).'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Show changes without saving.')
        parser.add_argument('--limit', type=int, default=0, help='Limit number of records processed (0 = all).')

    def handle(self, *args, **options):
        dry = options.get('dry_run', False)
        limit = int(options.get('limit') or 0)

        qs = FinanceRequestIndex.objects.all().order_by('-updated_at')
        if limit > 0:
            qs = qs[:limit]

        updated = 0
        scanned = 0

        for idx in qs:
            scanned += 1
            new_title = None

            mk = (idx.module_key or '').strip()
            rid = (idx.request_id or '').strip()
            if not mk or not rid:
                continue

            if mk in ('pharmacy_license', 'pharmacy_licenses'):
                rec = PharmacyLicense.objects.filter(id=rid).first()
                if rec:
                    new_title = _derive_pharmacy_license_title(rec)
            elif mk == 'legal_consultation':
                rec = LegalConsultation.objects.filter(id=rid).first()
                if rec:
                    new_title = _derive_legal_consultation_title(rec)

            if not new_title:
                continue

            old_title = (idx.title or '').strip()
            if old_title == new_title:
                continue

            if dry:
                self.stdout.write(f'- {mk}:{rid} "{old_title}" -> "{new_title}"')
            else:
                FinanceRequestIndex.objects.filter(id=idx.id).update(title=new_title)
            updated += 1

        mode = 'DRY RUN' if dry else 'APPLIED'
        self.stdout.write(self.style.SUCCESS(f'{mode}: scanned={scanned}, updated={updated}'))

