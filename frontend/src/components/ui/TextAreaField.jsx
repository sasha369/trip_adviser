export function TextAreaField({ id, label, error, hint, className, rows = 3, ...rest }) {
  return (
    <div className={['field', error && 'field--invalid', className].filter(Boolean).join(' ')}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        className="field__input field__textarea"
        aria-invalid={error ? 'true' : undefined}
        {...rest}
      />
      {error && (
        <p id={`${id}-error`} className="field__error t-meta" role="alert">
          {error}
        </p>
      )}
      {hint && !error && <p className="t-meta field__hint">{hint}</p>}
    </div>
  )
}
