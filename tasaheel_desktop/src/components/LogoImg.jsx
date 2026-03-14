import { useTheme } from '../contexts/ThemeContext'

export default function LogoImg({ className = '', alt = 'تساهيل', ...props }) {
  const { isDark } = useTheme()
  return (
    <img
      src={isDark ? '/darkmode.png' : '/lightmode.png'}
      alt={alt}
      className={className}
      {...props}
    />
  )
}
