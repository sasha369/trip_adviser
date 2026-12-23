import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Layout } from '../components/Layout'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { Skeleton } from '../components/ui/Skeleton'
import { SelectField } from '../components/ui/SelectField'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { TripStatusChip } from '../components/ui/Chip'
import { Icon } from '../components/ui/Icon'
import { RouteTrack } from '../components/ui/RouteTrack'
import { TripFormModal } from '../components/TripFormModal'
import { CopyTripModal } from '../components/CopyTripModal'
import { DaysTab } from './trip/DaysTab'
import { TicketsTab } from './trip/TicketsTab'
import { PackingTab } from './trip/PackingTab'
import { MediaTab } from './trip/MediaTab'
import { tripsApi } from '../api/tripsApi'
import { authApi } from '../api/authApi'
import { extractError } from '../api/client'
import { formatDateLong } from '../utils/date'

const TABS = [
  { key: 'days', label: 'trip.tabs_days' },
  { key: 'tickets', label: 'trip.tabs_tickets' },
  { key: 'packing', label: 'trip.tabs_packing' },
  { key: 'media', label: 'trip.tabs_media' },
]

const STATUS_KEYS = {
  planned: 'trip.status_planned',
  active: 'trip.status_active',
  completed: 'trip.status_completed',
}

export function TripPage() {
  const { t } = useTranslation()
  const { tripId, tab: rawTab } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editOpen, setEditOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const tab = TABS.some((item) => item.key === rawTab) ? rawTab : 'days'

  const tripQuery = useQuery({
    queryKey: ['trip', tripId],
    queryFn: () => tripsApi.get(tripId),
    retry: false,
  })

  const travelersQuery = useQuery({
    queryKey: ['travelers'],
    queryFn: () => authApi.travelers.list(),
  })

  const travelersById = useMemo(() => {
    const map = {}
    for (const traveler of travelersQuery.data ?? []) map[traveler.id] = traveler
    return map
  }, [travelersQuery.data])

  const statusMutation = useMutation({
    mutationFn: (status) => tripsApi.update(tripId, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', tripId] })
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      toast.success(t('trip.status_updated'))
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const deleteMutation = useMutation({
    mutationFn: () => tripsApi.remove(tripId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      toast.success(t('trip.deleted'))
      setDeleteOpen(false)
      navigate('/')
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  if (tripQuery.isPending) {
    return (
      <Layout section={t('trip.loading')}>
        <div className="stack" role="status" aria-label={t('trip.loading')}>
          <Skeleton style={{ height: 180 }} />
          <Skeleton style={{ height: 48 }} />
          <Skeleton style={{ height: 240 }} />
        </div>
      </Layout>
    )
  }

  if (tripQuery.isError) {
    const normalized = extractError(tripQuery.error)
    if (normalized.status === 404) {
      return (
        <Layout section={t('trip.not_found')}>
          <div className="card empty-state">
            <h1 className="t-display" style={{ margin: 0 }}>
              {t('trip.not_found')}
            </h1>
            <Link className="btn btn--primary" to="/">
              <span>{t('trip.back')}</span>
            </Link>
          </div>
        </Layout>
      )
    }
    return (
      <Layout section={t('trip.load_failed')}>
        <Alert
          kind="error"
          title={t('trip.load_failed')}
          action={
            <Button variant="secondary" onClick={() => tripQuery.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {normalized.detail}
        </Alert>
        <Link className="btn btn--secondary" to="/">
          <span>{t('trip.back')}</span>
        </Link>
      </Layout>
    )
  }

  const trip = tripQuery.data
  const effectiveStatus = trip.effective_status ?? trip.status ?? 'planned'
  const travelerNames = (trip.travelers ?? [])
    .map((id) => {
      const traveler = travelersById[id]
      if (!traveler) return null
      return `${traveler.first_name ?? ''} ${traveler.last_name ?? ''}`.trim()
    })
    .filter(Boolean)

  return (
    <Layout section={trip.title}>
      <Link to="/" className="btn btn--ghost trip-back">
        <Icon name="arrowLeft" size={16} />
        <span>{t('trip.back')}</span>
      </Link>

      <section className="card trip-head" aria-label={trip.title}>
        <div className="trip-head__main">
          <div className="trip-head__intro">
            <h1 className="t-display trip-head__title">{trip.title}</h1>
            <RouteTrack origin={trip.origin} destination={trip.destination} />
            <p className="t-meta trip-head__meta">
              {t('home.dates', {
                start: formatDateLong(trip.start_date),
                end: formatDateLong(trip.end_date),
              })}
            </p>
            <p className="t-meta trip-head__meta">
              {travelerNames.length
                ? `${t('trip.travelers')}: ${travelerNames.join(', ')}`
                : t('trip.no_travelers')}
            </p>
            <p className="t-meta trip-head__meta">
              {t('trip.days_count', { count: (trip.days ?? []).length })}
            </p>
          </div>
          <div className="trip-head__status">
            <TripStatusChip status={effectiveStatus} />
            <SelectField
              id="trip-status"
              label={t('trip.status')}
              className="field--compact"
              value={effectiveStatus}
              onChange={(e) => {
                if (e.target.value !== effectiveStatus) statusMutation.mutate(e.target.value)
              }}
            >
              {Object.entries(STATUS_KEYS).map(([value, key]) => (
                <option key={value} value={value}>
                  {t(key)}
                </option>
              ))}
            </SelectField>
            {trip.status_manual && (
              <span className="t-meta trip-head__manual">{t('trip.manual_override')}</span>
            )}
          </div>
        </div>
        <div className="trip-head__actions">
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            {t('trip.edit')}
          </Button>
          <Button variant="secondary" onClick={() => setCopyOpen(true)}>
            {t('trip.copy')}
          </Button>
          <Button variant="danger-ghost" onClick={() => setDeleteOpen(true)}>
            {t('trip.delete')}
          </Button>
        </div>
      </section>

      <nav className="tabs trip-tabs" aria-label={trip.title}>
        {TABS.map((item) => (
          <Link
            key={item.key}
            to={`/trips/${trip.id}/${item.key}`}
            role="tab"
            aria-selected={tab === item.key}
            className={`tab ${tab === item.key ? 'tab--active' : ''}`}
          >
            {t(item.label)}
          </Link>
        ))}
      </nav>

      <div className="trip-tab-content">
        {tab === 'days' && <DaysTab trip={trip} />}
        {tab === 'tickets' && <TicketsTab trip={trip} />}
        {tab === 'packing' && <PackingTab trip={trip} />}
        {tab === 'media' && <MediaTab trip={trip} />}
      </div>

      <TripFormModal open={editOpen} onClose={() => setEditOpen(false)} trip={trip} />
      <CopyTripModal open={copyOpen} onClose={() => setCopyOpen(false)} trip={trip} />
      <ConfirmDialog
        open={deleteOpen}
        title={t('trip.delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
      >
        {t('trip.delete_confirm_text', { title: trip.title })}
      </ConfirmDialog>
    </Layout>
  )
}
