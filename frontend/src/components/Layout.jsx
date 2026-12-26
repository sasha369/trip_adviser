import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../stores/authStore'
import { useApplyTheme, useTheme } from '../stores/themeStore'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'
import { LanguageSwitcher } from './ui/LanguageSwitcher'
import { RouteTrack } from './ui/RouteTrack'

function LogoMark() {
  return (
    <svg className="logo-mark" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 17h4a4 4 0 0 0 4-4v-2a4 4 0 0 1 4-4h4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeDasharray="1 4"
      />
      <circle cx="4" cy="17" r="2.2" fill="currentColor" />
      <circle cx="20" cy="7" r="2.2" fill="currentColor" />
    </svg>
  )
}

/**
 * Постоянная верхняя шапка: логотип, разделы, создание поездки,
 * профиль, тема и выход. Шапка выровнена по ширине контента.
 */
export function Layout({ section, children, maxWidth = 1200, onCreate }) {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuth((s) => s.user)
  const logout = useAuth((s) => s.logout)
  const theme = useApplyTheme()
  const toggleTheme = useTheme((s) => s.toggleTheme)

  const onLogout = () => {
    logout()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  return (
    <div>
      <header className="header" role="banner">
        <div className="header__inner" style={{ maxWidth }}>
          <div className="header__brand">
            <Link to="/" className="header__logo">
              <LogoMark />
              <span>{t('app.name')}</span>
            </Link>
            {section && <span className="header__section">{section}</span>}
          </div>
          <nav className="header__nav" aria-label={t('app.name')}>
            <Link
              to="/"
              className="header__link t-label"
              aria-current={location.pathname === '/' ? 'page' : undefined}
            >
              {t('nav.home')}
            </Link>
            <Link
              to="/profile"
              className="header__link t-label"
              aria-current={location.pathname === '/profile' ? 'page' : undefined}
            >
              {t('nav.profile')}
            </Link>
          </nav>
          <div className="header__actions">
            {onCreate && (
              <Button onClick={onCreate} className="header__create">
                {t('nav.create_trip')}
              </Button>
            )}
            <LanguageSwitcher className="header__lang" />
            <button
              type="button"
              className="btn btn--ghost btn--icon header__theme"
              onClick={toggleTheme}
              aria-label={t('nav.theme_toggle')}
              title={t('nav.theme_toggle')}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
            </button>
            {user?.name && (
              <span className="header__user" title={user.email}>
                {user.name}
              </span>
            )}
            <Button variant="ghost" onClick={onLogout} className="header__logout">
              {t('nav.logout')}
            </Button>
          </div>
        </div>
      </header>
      <main
        id="content"
        className="page"
        style={{ maxWidth, margin: '0 auto' }}
        data-path={location.pathname}
      >
        {children}
      </main>
    </div>
  )
}

/**
 * Гостевой экран: форма слева, превью реальной поездки справа.
 * Все строки превью проходят через i18n; визуал декоративный (aria-hidden).
 */
export function AuthLayout({ title, subtitle, children }) {
  const { t } = useTranslation()
  useApplyTheme()
  const previewDays = [
    { n: 1, title: t('auth.preview.day_1') },
    { n: 2, title: t('auth.preview.day_2') },
    { n: 3, title: t('auth.preview.day_3') },
  ]

  return (
    <div className="gate gate--auth" data-testid="guest-layout">
      <div className="auth-shell">
        <section className="auth-panel">
          <div className="auth-brand">
            <span className="header__logo auth-logo">
              <LogoMark />
              <span>{t('app.name')}</span>
            </span>
            <LanguageSwitcher />
          </div>
          <div className="auth-card">
            {title && <h1 className="t-display auth-title">{title}</h1>}
            {subtitle && <p className="t-body auth-subtitle">{subtitle}</p>}
            {children}
          </div>
        </section>
        <aside className="auth-visual" aria-hidden="true">
          <div className="trip-preview">
            <div className="trip-preview__head">
              <span className="trip-preview__kicker">{t('auth.preview.kicker')}</span>
              <span className="trip-preview__code">{t('auth.preview.code')}</span>
            </div>
            <h2 className="trip-preview__title">{t('auth.preview.title')}</h2>
            <p className="trip-preview__dates">{t('auth.preview.dates')}</p>
            <RouteTrack
              origin={t('auth.preview.origin')}
              destination={t('auth.preview.destination')}
            />
            <ol className="trip-preview__days">
              {previewDays.map((day) => (
                <li key={day.n}>
                  <span className="trip-preview__day-num">{t('days.day_n', { n: day.n })}</span>
                  <span className="trip-preview__day-title">{day.title}</span>
                </li>
              ))}
            </ol>
            <dl className="trip-preview__stats">
              <div>
                <dt>{t('auth.preview.tickets')}</dt>
                <dd>{t('auth.preview.tickets_value')}</dd>
              </div>
              <div>
                <dt>{t('auth.preview.packing')}</dt>
                <dd>{t('auth.preview.packing_value')}</dd>
              </div>
            </dl>
          </div>
          <p className="t-meta auth-visual__caption">{t('auth.preview.caption')}</p>
        </aside>
      </div>
    </div>
  )
}
