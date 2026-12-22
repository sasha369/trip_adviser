import { useTranslation } from 'react-i18next'

const TRIP_STATUS = {
  planned: { kind: 'planned', icon: '◷', key: 'trip.status_planned' },
  active: { kind: 'active', icon: '●', key: 'trip.status_active' },
  completed: { kind: 'done', icon: '✓', key: 'trip.status_completed' },
}

const TICKET_STATUS = {
  required: { kind: 'planned', icon: '○', key: 'tickets.status_required' },
  booked: { kind: 'active', icon: '◐', key: 'tickets.status_booked' },
  purchased: { kind: 'done', icon: '✓', key: 'tickets.status_purchased' },
}

export function Chip({ kind = 'planned', icon, children }) {
  return (
    <span className={`chip chip--${kind} t-label`}>
      {icon && (
        <span className="chip__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  )
}

export function TripStatusChip({ status }) {
  const { t } = useTranslation()
  const meta = TRIP_STATUS[status] ?? TRIP_STATUS.planned
  return (
    <Chip kind={meta.kind} icon={meta.icon}>
      {t(meta.key)}
    </Chip>
  )
}

export function TicketStatusChip({ status }) {
  const { t } = useTranslation()
  const meta = TICKET_STATUS[status] ?? TICKET_STATUS.required
  return (
    <Chip kind={meta.kind} icon={meta.icon}>
      {t(meta.key)}
    </Chip>
  )
}

export function tripStatusMeta(status) {
  return TRIP_STATUS[status] ?? TRIP_STATUS.planned
}

export function ticketStatusMeta(status) {
  return TICKET_STATUS[status] ?? TICKET_STATUS.required
}
