import { Icon } from './Icon'

const ICONS = { error: 'alert', success: 'check', warning: 'alert', info: 'info' }

export function Alert({ kind = 'error', title, children, action }) {
  return (
    <div
      className={`alert alert--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      {...(kind === 'error' ? { 'aria-live': 'assertive' } : { 'aria-live': 'polite' })}
    >
      <span className="alert__icon" aria-hidden="true">
        <Icon name={ICONS[kind] ?? 'alert'} size={18} />
      </span>
      <div className="alert__content">
        {title && <p className="t-label alert__title">{title}</p>}
        {children && <div className="t-meta alert__text">{children}</div>}
      </div>
      {action && <div className="alert__action">{action}</div>}
    </div>
  )
}
