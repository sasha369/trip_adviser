export function SelectField({ id, label, error, hint, className, children, ...rest }) {
  return (
    <div className={['field', error && 'field--invalid', className].filter(Boolean).join(' ')}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="field__input field__select"
        aria-invalid={error ? 'true' : undefined}
        {...rest}
      >
        {children}
      </select>
      {error && (
        <p id={`${id}-error`} className="field__error t-meta" role="alert">
          {error}
        </p>
      )}
      {hint && !error && <p className="t-meta field__hint">{hint}</p>}
    </div>
  )
}
