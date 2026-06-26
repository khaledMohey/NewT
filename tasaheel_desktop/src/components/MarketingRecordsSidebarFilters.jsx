import { ORDER_CLASS_FILTER_OPTIONS } from '../utils/orderClass'

const selectClass =
  'w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm focus:outline-none focus:border-cyan-500'

const MarketingRecordsSidebarFilters = ({
  variant = 'orders',
  classFilter,
  onClassFilterChange,
  facilityFilter = '',
  onFacilityFilterChange = () => {},
  requestTypeFilter = '',
  onRequestTypeFilterChange = () => {},
  listingTypeFilter = '',
  onListingTypeFilterChange = () => {},
  facilityTypeFilter = '',
  onFacilityTypeFilterChange = () => {},
  statusFilter,
  onStatusFilterChange,
  onClear,
}) => {
  const hasActive =
    classFilter ||
    facilityFilter ||
    requestTypeFilter ||
    listingTypeFilter ||
    facilityTypeFilter ||
    (statusFilter || '').trim()

  return (
    <div className="space-y-2 mb-2 border-t border-slate-600/40 pt-2">
      <p className="text-[11px] text-slate-500">فلاتر</p>
      <div>
        <label className="block text-[11px] text-slate-400 mb-0.5">Class</label>
        <select value={classFilter} onChange={(e) => onClassFilterChange(e.target.value)} className={selectClass}>
          {ORDER_CLASS_FILTER_OPTIONS.map((o) => (
            <option key={o.value || 'all'} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {variant === 'orders' && (
        <>
          <div>
            <label className="block text-[11px] text-slate-400 mb-0.5">نوع المنشأة</label>
            <select value={facilityFilter} onChange={(e) => onFacilityFilterChange(e.target.value)} className={selectClass}>
              <option value="">الكل</option>
              <option value="صيدلية">صيدلية</option>
              <option value="مخزن">مخزن</option>
              <option value="مستشفي">مستشفي</option>
              <option value="عيادة">عيادة</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-0.5">نوع التعامل</label>
            <select value={requestTypeFilter} onChange={(e) => onRequestTypeFilterChange(e.target.value)} className={selectClass}>
              <option value="">الكل</option>
              <option value="ايجار">ايجار</option>
              <option value="بيع">بيع</option>
              <option value="استثمار">استثمار</option>
            </select>
          </div>
        </>
      )}
      {variant === 'offers-pharmacy' && (
        <div>
          <label className="block text-[11px] text-slate-400 mb-0.5">نوع العرض</label>
          <select value={listingTypeFilter} onChange={(e) => onListingTypeFilterChange(e.target.value)} className={selectClass}>
            <option value="">الكل</option>
            <option value="sale">بيع</option>
            <option value="rent">إيجار</option>
            <option value="license_sale">بيع رخصة</option>
          </select>
        </div>
      )}
      {variant === 'offers-warehouse' && (
        <div>
          <label className="block text-[11px] text-slate-400 mb-0.5">نوع العرض</label>
          <select value={listingTypeFilter} onChange={(e) => onListingTypeFilterChange(e.target.value)} className={selectClass}>
            <option value="">الكل</option>
            <option value="sale">بيع</option>
            <option value="rent">إيجار</option>
          </select>
        </div>
      )}
      {variant === 'offers-clinic' && (
        <div>
          <label className="block text-[11px] text-slate-400 mb-0.5">نوع المنشأة</label>
          <select value={facilityTypeFilter} onChange={(e) => onFacilityTypeFilterChange(e.target.value)} className={selectClass}>
            <option value="">الكل</option>
            <option value="عيادة">عيادة</option>
            <option value="مركز طبي">مركز طبي</option>
          </select>
        </div>
      )}
      <div>
        <label className="block text-[11px] text-slate-400 mb-0.5">حالة الطلب</label>
        <input
          type="text"
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
          placeholder="جزء من الحالة..."
          className={selectClass}
        />
      </div>
      {hasActive && onClear ? (
        <button type="button" onClick={onClear} className="w-full py-1.5 rounded-lg bg-slate-600/80 hover:bg-slate-500 text-white text-xs">
          مسح الفلاتر
        </button>
      ) : null}
    </div>
  )
}

export default MarketingRecordsSidebarFilters
