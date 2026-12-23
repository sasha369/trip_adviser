import { useTranslation } from 'react-i18next'
import { Icon } from './Icon'

const NEXT = { ru: 'en', en: 'ru' }

/**
 * Переключатель языка: показывает язык, на который переключит,
 * и меняет локаль i18n (выбор сохраняется в localStorage).
 */
export function LanguageSwitcher({ className }) {
  const { t, i18n } = useTranslation()
  const current = (i18n.resolvedLanguage || i18n.language || 'ru').startsWith('en') ? 'en' : 'ru'
  const next = NEXT[current]

  return (
    <button
      type="button"
      className={['btn', 'btn--ghost', 'lang-switch', className].filter(Boolean).join(' ')}
      onClick={() => i18n.changeLanguage(next)}
      aria-label={t('nav.language_toggle')}
      title={t('nav.language_toggle')}
    >
      <Icon name="globe" size={18} />
      <span className="lang-switch__code">{next.toUpperCase()}</span>
    </button>
  )
}
