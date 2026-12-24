import { useTranslation } from 'react-i18next'

const TRIP_STATUS = {
  planned: { kind: 'planned', key: 'trip.status_planned' },
  active: { kind: 'active', key: 'trip.status_active' },
  completed: { kind: 'done', key: 'trip.status_completed' },
}

const TICKET_STATUS = {
  required: { kind: 'planned', key: 'tickets.status_required' },
  booked: { kind: 'active', key: 'tickets.status_booked' },
  purchased: { kind: 'done', key: 'tickets.status_purchased' },
}

export function Chip({ kind = 'planned', dot = true, children }) {
  return (
    <span className={`chip chip--${kind} t-label`}>
      {dot && <span className="chip__dot" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  )
}

export function TripStatusChip({ status }) {
  const { t } = useTranslation()
  const meta = TRIP_STATUS[status] ?? TRIP_STATUS.planned
  return <Chip kind={meta.kind}>{t(meta.key)}</Chip>
}

export function TicketStatusChip({ status }) {
  const { t } = useTranslation()
  const meta = TICKET_STATUS[status] ?? TICKET_STATUS.required
  return <Chip kind={meta.kind}>{t(meta.key)}</Chip>
}

export function tripStatusMeta(status) {
  return TRIP_STATUS[status] ?? TRIP_STATUS.planned
}

export function ticketStatusMeta(status) {
  return TICKET_STATUS[status] ?? TICKET_STATUS.required
}
