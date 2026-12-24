// The client statement lists the papers a licence request needs and which are in.
const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

test('licence progress per type', async () => {
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, root: path.join(__dirname, '..'), logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
  try {
    const { licenseProgress } = await vite.ssrLoadModule('/src/utils/licenseDocuments.js')
    const general = licenseProgress({
      license_type: 'صيدلية عامة',
      location_data: JSON.stringify({ fulfillment_water: true, fulfillment_water_document_date: '2026-01-02', fulfillment_electricity_images: ['stored-file:1'] }),
    })
    assert.deepStrictEqual([general.papers.length, general.done, general.issued], [9, 2, false])
    assert.deepStrictEqual(general.papers.find((p) => p.label === 'ايصال مياه'), { label: 'ايصال مياه', done: true, date: '2026-01-02' })

    const count = (license_type, data = {}) => licenseProgress({ license_type, location_data: data })?.papers.length
    assert.deepStrictEqual(
      ['محل خزن تابع صيدلية', 'مخازن', 'ملحق تابع مخزن ادوية', 'مستشفى', 'عيادة خاصة', 'مركز طبي متخصص', 'تجديد مدة سريان مخزن', 'تعديل رسم هندسي - إضافة', 'تعديل رسم هندسي - حذف'].map((t) => count(t)),
      [5, 17, 15, 14, 19, 20, 10, 4, 3],
    )
    assert.strictEqual(count('نقل ملكية', { transfer_kind: 'مخزن' }), 17)
    assert.strictEqual(licenseProgress({ license_type: 'نقل ملكية', location_data: { fulfillment: { 'شهادة ميلاد': true } } }).done, 1)
    assert.strictEqual(licenseProgress({ license_type: 'إلغاء ترخيص' }), null)
  } finally {
    await vite.close()
  }
})
