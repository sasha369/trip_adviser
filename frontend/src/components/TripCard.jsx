import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { TripStatusChip } from './ui/Chip'
import { Button } from './ui/Button'
import { ticketsApi } from '../api/ticketsApi'
import { packingApi } from '../api/packingApi'
import { formatDate } from '../utils/date'

export function TripCard({ trip, travelersById, onDelete }) {
  const { t } = useTranslation()
  const status = trip.effective_status ?? trip.status

  const ticketsQuery = useQuery({
    queryKey: ['trip', trip.id, 'tickets'],
    queryFn: () => ticketsApi.list(trip.id),
    staleTime: 30000,
  })
  const packingQuery = useQuery({
    queryKey: ['trip', trip.id, 'packing'],
    queryFn: () => packingApi.listItems(trip.id),
    staleTime: 30000,
  })

  const travelerIds = Array.isArray(trip.travelers) ? trip.travelers : []
  const travelerNames = travelerIds
    .map((id) => {
      const item = travelersById?.[id]
      if (!item) return null
      return `${item.first_name ?? ''} ${item.last_name ?? ''}`.trim()
    })
    .filter(Boolean)

  const ticketList = ticketsQuery.data ?? []
  const bought = ticketList.filter((item) => item.status === 'purchased').length
  const items = packingQuery.data ?? []
  const packed = items.filter((item) => item.is_packed).length

  return (
    <article className="card trip-card">
      <div className="trip-card__head">
        <h2 className="t-heading trip-card__title">
          <Link to={`/trips/${trip.id}`}>{trip.title}</Link>
        </h2>
        <TripStatusChip status={status} />
      </div>
      <p className="t-meta trip-card__meta">
        {t('home.dates', { start: formatDate(trip.start_date), end: formatDate(trip.end_date) })}
      </p>
      <p className="t-meta trip-card__meta">
        {t('home.route', { origin: trip.origin, destination: trip.destination })}
      </p>
      <p className="t-meta trip-card__meta">
        {travelerNames.length
          ? t('home.travelers_names', { names: travelerNames.join(', ') })
          : t('home.travelers_count', { count: travelerIds.length })}
      </p>
      <div className="trip-card__progress">
        <p className="t-meta trip-card__meta">
          {ticketList.length
            ? t('home.tickets_progress', { bought, total: ticketList.length })
            : t('home.tickets_none')}
        </p>
        <p className="t-meta trip-card__meta">
          {items.length
            ? t('home.packing_progress', { packed, total: items.length })
            : t('home.packing_none')}
        </p>
      </div>
      <div className="trip-card__actions">
        <Link className="btn btn--secondary" to={`/trips/${trip.id}`}>
          {t('home.open')}
        </Link>
        <Button variant="ghost" onClick={() => onDelete?.(trip)}>
          {t('home.delete')}
        </Button>
      </div>
    </article>
  )
}
