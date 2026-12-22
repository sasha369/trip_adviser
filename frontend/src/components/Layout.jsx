import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../stores/authStore'
import { useApplyTheme, useTheme } from '../stores/themeStore'
import { Button } from './ui/Button'

/**
 * Постоянная верхняя шапка (design.md §2): логотип, имя раздела,
 * «Создать путешествие» (на доме), «Профиль», тема и выход.
 */
export function Layout({ section, children, maxWidth = 1080, onCreate }) {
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
        <div className="header__brand">
          <Link to="/" className="header__logo">
            {t('app.name')}
          </Link>
          {section && <span className="header__section">{section}</span>}
        </div>
        <div className="header__actions">
          {onCreate && (
            <Button onClick={onCreate} className="header__create">
              {t('nav.create_trip')}
            </Button>
          )}
          <Link to="/" className="header__link t-label" aria-current={location.pathname === '/' ? 'page' : undefined}>
            {t('nav.home')}
          </Link>
          <Link
            to="/profile"
            className="header__link t-label"
            aria-current={location.pathname === '/profile' ? 'page' : undefined}
          >
            {t('nav.profile')}
          </Link>
          <button
            type="button"
            className="btn btn--ghost btn--icon"
            onClick={toggleTheme}
            aria-label={t('nav.theme_toggle')}
            title={t('nav.theme_toggle')}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          {user?.name && (
            <span className="header__user" title={user.email}>
              {user.name}
            </span>
          )}
          <Button variant="ghost" onClick={onLogout}>
            {t('nav.logout')}
          </Button>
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

export function AuthLayout({ title, subtitle, children }) {
  const { t } = useTranslation()
  useApplyTheme()
  return (
    <div className="gate" data-testid="guest-layout">
      <div className="card auth-card">
        <p className="t-meta" style={{ marginTop: 0 }}>
          {t('app.name')}
        </p>
        {title && (
          <h1 className="t-display" style={{ margin: '0 0 var(--space-2)' }}>
            {title}
          </h1>
        )}
        {subtitle && (
          <p className="t-body" style={{ color: 'var(--color-text-muted)', marginTop: 0 }}>
            {subtitle}
          </p>
        )}
        {children}
      </div>
    </div>
  )
}
