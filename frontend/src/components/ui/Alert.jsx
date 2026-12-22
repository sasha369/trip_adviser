export function Alert({ kind = 'error', title, children, action }) {
  const icons = { error: '⚠', success: '✓', warning: '⚠', info: 'ℹ' }
  return (
    <div
      className={`alert alert--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      {...(kind === 'error' ? { 'aria-live': 'assertive' } : { 'aria-live': 'polite' })}
    >
      <span className="alert__icon" aria-hidden="true">
        {icons[kind] ?? '⚠'}
      </span>
      <div className="alert__content">
        {title && <p className="t-label alert__title">{title}</p>}
        {children && <div className="t-meta alert__text">{children}</div>}
      </div>
      {action && <div className="alert__action">{action}</div>}
    </div>
  )
}
