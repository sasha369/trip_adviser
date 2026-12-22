import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Layout } from '../components/Layout'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { Skeleton } from '../components/ui/Skeleton'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { TripCard } from '../components/TripCard'
import { TripFormModal } from '../components/TripFormModal'
import { tripsApi } from '../api/tripsApi'
import { notificationsApi } from '../api/notificationsApi'
import { authApi } from '../api/authApi'
import { extractError } from '../api/client'

const FILTERS = [
  { key: null, label: 'home.filter_all' },
  { key: 'planned', label: 'home.filter_planned' },
  { key: 'active', label: 'home.filter_active' },
  { key: 'completed', label: 'home.filter_completed' },
]

const REMINDER_SECTIONS = {
  ticket_purchase: 'tickets',
  packing: 'packing',
  day_event: 'days',
  post_trip: 'media',
}

/**
 * S2 · Список путешествий (дом): полоса напоминаний, фильтры статуса,
 * карточки с прогрессом, создание и удаление (design §4 S2).
 */
export function HomePage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const trips = useQuery({
    queryKey: ['trips', filter ?? 'all'],
    queryFn: () => tripsApi.list(filter ? { status: filter } : undefined),
  })

  const logQuery = useQuery({
    queryKey: ['notifications', 'log'],
    queryFn: () => notificationsApi.getLog(),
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

  const deleteMutation = useMutation({
    mutationFn: (id) => tripsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      toast.success(t('home.deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(extractError(error).detail)
    },
  })

  const tripList = useMemo(() => {
    const list = trips.data ?? []
    if (!filter) return list
    return list.filter((trip) => (trip.effective_status ?? trip.status) === filter)
  }, [trips.data, filter])

  const reminders = (logQuery.data ?? []).slice(0, 3)

  return (
    <Layout section={t('nav.home')} onCreate={() => setCreateOpen(true)}>
      <div className="trips-toolbar">
        <h1 className="t-display" style={{ margin: 0 }}>
          {t('nav.home')}
        </h1>
      </div>

      {reminders.length > 0 && (
        <section className="reminders" aria-label={t('home.reminders_title')}>
          {reminders.map((item) => {
            const section = REMINDER_SECTIONS[item.type] ?? 'days'
            const to = item.trip ? `/trips/${item.trip}/${section}` : '/'
            return (
              <div key={item.id} className="alert alert--warning reminder">
                <span className="alert__icon" aria-hidden="true">
                  ⏰
                </span>
                <div className="alert__content">
                  <p className="t-label alert__title">{item.title}</p>
                  {item.message && <p className="t-meta alert__text">{item.message}</p>}
                </div>
                <div className="alert__action">
                  <Link className="btn btn--secondary btn--small" to={to}>
                    {t('home.reminder_open')}
                  </Link>
                </div>
              </div>
            )
          })}
        </section>
      )}

      <div className="tabs" role="tablist" aria-label={t('nav.home')}>
        {FILTERS.map((item) => (
          <button
            key={item.key ?? 'all'}
            type="button"
            role="tab"
            aria-selected={filter === item.key}
            className={`tab ${filter === item.key ? 'tab--active' : ''}`}
            onClick={() => setFilter(item.key)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      {trips.isPending && (
        <div className="trips-skeletons" role="status" aria-label={t('home.skeleton_hint')}>
          {Array.from({ length: 3 }, (_, i) => (
            <div className="card" key={i} style={{ padding: 'var(--space-4)' }}>
              <Skeleton style={{ height: 20, width: '60%', marginBottom: 12 }} />
              <Skeleton style={{ height: 14, width: '80%', marginBottom: 8 }} />
              <Skeleton style={{ height: 14, width: '50%' }} />
            </div>
          ))}
        </div>
      )}

      {trips.isError && (
        <Alert
          kind="error"
          title={t('home.load_failed')}
          action={
            <Button variant="secondary" onClick={() => trips.refetch()}>
              {t('home.retry')}
            </Button>
          }
        >
          {extractError(trips.error).detail}
        </Alert>
      )}

      {trips.isSuccess && tripList.length === 0 && (
        <div className="trips-empty card" role="status">
          <h2 className="t-heading" style={{ margin: 0 }}>
            {t('home.empty_title')}
          </h2>
          <p className="t-body" style={{ color: 'var(--color-text-muted)', margin: 0 }}>
            {t('home.empty_hint')}
          </p>
          <Button onClick={() => setCreateOpen(true)}>{t('home.cta_create')}</Button>
        </div>
      )}

      {trips.isSuccess && tripList.length > 0 && (
        <div className="trips-grid">
          {tripList.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              travelersById={travelersById}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <TripFormModal open={createOpen} onClose={() => setCreateOpen(false)} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('home.delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('home.delete_confirm_text', { title: deleteTarget?.title ?? '' })}
      </ConfirmDialog>
    </Layout>
  )
}
