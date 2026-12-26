/**
 * Сигнатурная деталь продукта: линия маршрута с точками отправления и прибытия.
 * Текст маршрута остаётся одной строкой «Откуда → Куда».
 */
export function RouteTrack({ origin, destination, meta, compact = false }) {
  return (
    <div className={['route-track', compact && 'route-track--compact'].filter(Boolean).join(' ')}>
      <p className="route-track__labels">
        <span>{origin}</span>{' '}
        <span className="route-track__arrow" aria-hidden="true">
          →
        </span>{' '}
        <span>{destination}</span>
      </p>
      <div className="route-track__rule" aria-hidden="true">
        <span className="route-track__dot" />
        {meta ? (
          <span className="route-track__meta">{meta}</span>
        ) : (
          <span className="route-track__dash" />
        )}
        <span className="route-track__dot route-track__dot--end" />
      </div>
    </div>
  )
}
