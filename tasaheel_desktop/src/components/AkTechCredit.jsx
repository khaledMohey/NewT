import { AK_TECH_CREDIT_TEXT, AK_TECH_PHONE, getAkTechLogoSrc } from '../utils/akTechBrand'

/**
 * شارة "created by AK Tech" + اللوجو — تُعرض في الواجهة والطباعة.
 * @param {'screen'|'print'|'subtle'} variant
 */
const AkTechCredit = ({
  className = '',
  variant = 'screen',
  compact = false,
}) => {
  const logoSrc = getAkTechLogoSrc()
  const isSubtle = variant === 'subtle'
  const isPrint = variant === 'print'

  const wrapClass = [
    'flex items-center justify-center gap-2.5 select-none',
    compact ? 'gap-2' : 'gap-3',
    isPrint ? 'print-only' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const imgClass = compact ? 'h-7 w-auto object-contain' : 'h-9 w-auto object-contain'
  const inkClass = 'text-neutral-950'
  const textClass = [
    'font-bold tracking-wide whitespace-nowrap',
    compact ? 'text-xs' : 'text-sm',
    inkClass,
  ]
    .filter(Boolean)
    .join(' ')

  const phoneClass = [
    'font-bold whitespace-nowrap direction-ltr',
    compact ? 'text-xs' : 'text-sm',
    inkClass,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={wrapClass} dir="ltr" aria-label={`${AK_TECH_CREDIT_TEXT} ${AK_TECH_PHONE}`}>
      <img src={logoSrc} alt="AK Tech" className={imgClass} decoding="async" />
      <span className={textClass}>{AK_TECH_CREDIT_TEXT}</span>
      <span className={phoneClass}>{AK_TECH_PHONE}</span>
    </div>
  )
}

export default AkTechCredit
