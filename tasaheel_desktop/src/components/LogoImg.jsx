import { useTheme } from '../contexts/ThemeContext'
import { getLogoSrc } from '../utils/logoUrl'

export default function LogoImg({ className = '', alt = 'تساهيل', ...props }) {
  const { isDark } = useTheme()
  return (
    <img
      src={getLogoSrc(isDark)}
      alt={alt}
      className={className}
      {...props}
    />
  )
}
