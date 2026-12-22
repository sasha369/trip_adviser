import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Layout } from '../components/Layout'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { Chip } from '../components/ui/Chip'
import { Modal } from '../components/ui/Modal'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { TextField } from '../components/ui/TextField'
import { SelectField } from '../components/ui/SelectField'
import { Skeleton } from '../components/ui/Skeleton'
import { authApi } from '../api/authApi'
import { notificationsApi } from '../api/notificationsApi'
import { packingApi } from '../api/packingApi'
import { tripsApi } from '../api/tripsApi'
import { extractError } from '../api/client'
import { useAuth } from '../stores/authStore'
import { formatDate, formatDateTime } from '../utils/date'
import {
  DEFAULT_CATEGORY,
  PACKING_CATEGORIES,
  categoryKey,
  normalizeCategory,
} from '../utils/packing'

const OFFSETS = [
  { value: 3600, key: 'profile.offset_1h' },
  { value: 7200, key: 'profile.offset_2h' },
  { value: 21600, key: 'profile.offset_6h' },
  { value: 86400, key: 'profile.offset_1d' },
  { value: 259200, key: 'profile.offset_3d' },
]

const CHANNEL_KEYS = {
  email: 'profile.log_channel_email',
  push: 'profile.log_channel_push',
}

const LOG_TYPE_KEYS = {
  ticket_purchase: 'profile.log_type_ticket_purchase',
  packing: 'profile.log_type_packing',
  day_event: 'profile.log_type_day_event',
  post_trip: 'profile.log_type_post_trip',
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) output[i] = rawData.charCodeAt(i)
  return output
}

function travelerName(traveler) {
  return `${traveler?.first_name ?? ''} ${traveler?.last_name ?? ''}`.trim()
}

function ProfileForm() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ name: '', email: '' })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  const query = useQuery({
    queryKey: ['profile'],
    queryFn: async () => (await authApi.getProfile()).data,
  })

  useEffect(() => {
    if (!query.data) return
    setForm({ name: query.data.name ?? '', email: query.data.email ?? '' })
  }, [query.data])

  const mutation = useMutation({
    mutationFn: async (payload) => (await authApi.updateProfile(payload)).data,
    onSuccess: (updated) => {
      queryClient.setQueryData(['profile'], updated)
      useAuth.getState().setSession({ user: updated })
      setDetail(null)
      setFields({})
      toast.success(t('profile.profile_saved'))
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const onSubmit = async (event) => {
    event.preventDefault()
    setDetail(null)
    const next = {}
    if (!form.name.trim()) next.name = t('auth.name')
    if (!form.email.trim()) next.email = t('auth.email')
    if (Object.keys(next).length) {
      setFields(next)
      return
    }
    setFields({})
    try {
      await mutation.mutateAsync({ name: form.name.trim(), email: form.email.trim() })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <section className="card profile-section" aria-label={t('profile.profile_section')}>
      <h2 className="t-heading" style={{ marginTop: 0 }}>
        {t('profile.profile_section')}
      </h2>
      {query.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 44, marginBottom: 12 }} />
          <Skeleton style={{ height: 44 }} />
        </div>
      )}
      {query.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(query.error).detail}
        </Alert>
      )}
      {query.isSuccess && (
        <form onSubmit={onSubmit} noValidate>
          {detail && <Alert kind="error" title={detail} />}
          <TextField
            id="profile-name"
            label={t('profile.name')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            error={fields.name}
          />
          <TextField
            id="profile-email"
            type="email"
            label={t('profile.email')}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            error={fields.email}
          />
          <Button type="submit" loading={mutation.isPending}>
            {t('profile.save_profile')}
          </Button>
        </form>
      )}
    </section>
  )
}

function NotificationsForm() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    email_enabled: false,
    push_enabled: true,
    reminder_offset_seconds: 86400,
  })
  const [detail, setDetail] = useState(null)
  const [fields, setFields] = useState({})

  const query = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => notificationsApi.getPreferences(),
  })

  useEffect(() => {
    if (!query.data) return
    setForm({
      email_enabled: Boolean(query.data.email_enabled),
      push_enabled: Boolean(query.data.push_enabled),
      reminder_offset_seconds: query.data.reminder_offset_seconds ?? 86400,
    })
  }, [query.data])

  const mutation = useMutation({
    mutationFn: (payload) => notificationsApi.updatePreferences(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(['notification-preferences'], data)
      setDetail(null)
      setFields({})
      toast.success(t('profile.notifications_saved'))
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const onSubmit = async (event) => {
    event.preventDefault()
    setDetail(null)
    setFields({})
    try {
      await mutation.mutateAsync({
        email_enabled: form.email_enabled,
        push_enabled: form.push_enabled,
        reminder_offset_seconds: Number(form.reminder_offset_seconds),
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <section className="card profile-section" aria-label={t('profile.notifications_section')}>
      <h2 className="t-heading" style={{ marginTop: 0 }}>
        {t('profile.notifications_section')}
      </h2>
      {query.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 44, marginBottom: 12 }} />
          <Skeleton style={{ height: 44 }} />
        </div>
      )}
      {query.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(query.error).detail}
        </Alert>
      )}
      {query.isSuccess && (
        <form onSubmit={onSubmit} noValidate>
          {detail && <Alert kind="error" title={detail} />}
          <p className="t-meta" style={{ marginTop: 0 }}>
            {t('profile.notifications_hint')}
          </p>
          <div className="check-list">
            <label className="check-item">
              <input
                type="checkbox"
                checked={form.email_enabled}
                onChange={(e) => setForm({ ...form, email_enabled: e.target.checked })}
              />
              <span>{t('profile.email_enabled')}</span>
            </label>
            <label className="check-item">
              <input
                type="checkbox"
                checked={form.push_enabled}
                onChange={(e) => setForm({ ...form, push_enabled: e.target.checked })}
              />
              <span>{t('profile.push_enabled')}</span>
            </label>
          </div>
          {!form.email_enabled && !form.push_enabled && (
            <Alert kind="warning" title={t('profile.no_channels_hint')} />
          )}
          <SelectField
            id="reminder-offset"
            label={t('profile.reminder_offset')}
            value={form.reminder_offset_seconds}
            onChange={(e) =>
              setForm({ ...form, reminder_offset_seconds: Number(e.target.value) })
            }
            error={fields.reminder_offset_seconds}
          >
            {OFFSETS.map((offset) => (
              <option key={offset.value} value={offset.value}>
                {t(offset.key)}
              </option>
            ))}
          </SelectField>
          <Button type="submit" loading={mutation.isPending}>
            {t('profile.save_notifications')}
          </Button>
        </form>
      )}
    </section>
  )
}

function PushSection() {
  const { t } = useTranslation()
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  const [subscription, setSubscription] = useState(null)
  const [checking, setChecking] = useState(supported)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const keyQuery = useQuery({
    queryKey: ['push-public-key'],
    queryFn: () => notificationsApi.getPushKey(),
    enabled: supported,
  })

  useEffect(() => {
    if (!supported) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const registration = await navigator.serviceWorker.register('/push-sw.js')
        const existing = await registration.pushManager.getSubscription()
        if (!cancelled) setSubscription(existing)
      } catch {
        // В среде без реального SW просто показываем состояние «не подключено».
      } finally {
        if (!cancelled) setChecking(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [supported])

  const onConnect = async () => {
    setBusy(true)
    setError(null)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        toast.error(t('profile.push_denied'))
        return
      }
      const publicKey = keyQuery.data?.public_key
      if (!publicKey) {
        toast.error(t('profile.push_not_configured'))
        return
      }
      const registration = await navigator.serviceWorker.register('/push-sw.js')
      await navigator.serviceWorker.ready
      let sub = await registration.pushManager.getSubscription()
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        })
      }
      const json = sub.toJSON ? sub.toJSON() : {}
      const payload = {
        endpoint: json.endpoint ?? sub.endpoint,
        keys: {
          p256dh: json.keys?.p256dh ?? '',
          auth: json.keys?.auth ?? '',
        },
        browser: 'web',
        user_agent: navigator.userAgent,
      }
      await notificationsApi.subscribePush(payload)
      setSubscription(sub)
      toast.success(t('profile.push_saved'))
    } catch (err) {
      const message = extractError(err).detail || t('profile.push_error')
      setError(message)
      toast.error(t('profile.push_error'))
    } finally {
      setBusy(false)
    }
  }

  const onDisconnect = async () => {
    if (!subscription) return
    setBusy(true)
    setError(null)
    try {
      const endpoint = subscription.endpoint
      await subscription.unsubscribe()
      await notificationsApi.unsubscribePush(endpoint)
      setSubscription(null)
      toast.success(t('profile.push_removed'))
    } catch (err) {
      const message = extractError(err).detail || t('profile.push_error')
      setError(message)
      toast.error(t('profile.push_error'))
    } finally {
      setBusy(false)
    }
  }

  const publicKey = keyQuery.data?.public_key

  return (
    <section className="card profile-section" aria-label={t('profile.push_section')}>
      <h2 className="t-heading" style={{ marginTop: 0 }}>
        {t('profile.push_section')}
      </h2>
      {!supported && <Alert kind="info" title={t('profile.push_unsupported')} />}
      {supported && keyQuery.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 44 }} />
        </div>
      )}
      {supported && keyQuery.isError && (
        <Alert kind="error" title={t('profile.push_error')}>
          {extractError(keyQuery.error).detail}
        </Alert>
      )}
      {supported && keyQuery.isSuccess && !publicKey && (
        <Alert kind="info" title={t('profile.push_not_configured')} />
      )}
      {supported && keyQuery.isSuccess && publicKey && (
        <>
          {error && <Alert kind="error" title={error} />}
          <p className="t-body" role="status" style={{ marginTop: 0 }}>
            {checking
              ? t('common.loading')
              : subscription
                ? t('profile.push_connected')
                : t('profile.push_disconnected')}
          </p>
          {subscription ? (
            <Button variant="secondary" onClick={onDisconnect} loading={busy}>
              {t('profile.push_disconnect')}
            </Button>
          ) : (
            <Button onClick={onConnect} loading={busy} disabled={checking}>
              {t('profile.push_connect')}
            </Button>
          )}
        </>
      )}
    </section>
  )
}

function NotificationLog() {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['notifications', 'log'],
    queryFn: () => notificationsApi.getLog(),
  })
  const tripsQuery = useQuery({
    queryKey: ['trips', 'profile-map'],
    queryFn: () => tripsApi.list(),
  })
  const tripsById = useMemo(() => {
    const map = {}
    for (const trip of tripsQuery.data ?? []) map[trip.id] = trip.title
    return map
  }, [tripsQuery.data])

  const logs = query.data ?? []

  return (
    <section className="card profile-section" aria-label={t('profile.log_section')}>
      <h2 className="t-heading" style={{ marginTop: 0 }}>
        {t('profile.log_section')}
      </h2>
      {query.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 56, marginBottom: 8 }} />
          <Skeleton style={{ height: 56 }} />
        </div>
      )}
      {query.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(query.error).detail}
        </Alert>
      )}
      {query.isSuccess && logs.length === 0 && (
        <p className="t-meta" style={{ margin: 0 }}>
          {t('profile.log_empty')}
        </p>
      )}
      {query.isSuccess && logs.length > 0 && (
        <ul className="notification-log">
          {logs.map((item) => (
            <li key={item.id} className="notification-log__item">
              <div className="notification-log__head">
                <p className="t-label" style={{ margin: 0 }}>
                  {item.title}
                </p>
                <div className="notification-log__chips">
                  <Chip kind="planned">{t(CHANNEL_KEYS[item.channel] ?? item.channel)}</Chip>
                  <Chip kind="planned">{t(LOG_TYPE_KEYS[item.type] ?? item.type)}</Chip>
                </div>
              </div>
              {item.message && <p className="t-meta">{item.message}</p>}
              <p className="t-meta">
                {item.sent_at ? formatDateTime(item.sent_at) : t('profile.log_pending')}
                {item.trip && tripsById[item.trip]
                  ? ` · ${t('profile.log_trip', { title: tripsById[item.trip] })}`
                  : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function TravelerModal({ open, onClose, traveler = null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(traveler?.id)
  const [form, setForm] = useState({ first_name: '', last_name: '', birth_date: '' })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open) return
    setFields({})
    setDetail(null)
    setForm({
      first_name: traveler?.first_name ?? '',
      last_name: traveler?.last_name ?? '',
      birth_date: traveler?.birth_date ?? '',
    })
  }, [open, traveler])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit ? authApi.travelers.update(traveler.id, payload) : authApi.travelers.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['travelers'] })
      toast.success(isEdit ? t('profile.traveler_updated') : t('profile.traveler_added'))
      onClose?.()
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const onSubmit = async (event) => {
    event.preventDefault()
    setDetail(null)
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setFields({ first_name: t('trip_form.traveler_name_required') })
      return
    }
    setFields({})
    try {
      await mutation.mutateAsync({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        birth_date: form.birth_date || null,
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('profile.traveler_edit') : t('profile.traveler_add')}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="traveler-form" loading={mutation.isPending}>
            {t('profile.traveler_save')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="traveler-form" onSubmit={onSubmit} noValidate>
        <div className="form-row">
          <TextField
            id="traveler-first-name"
            label={t('profile.traveler_first_name')}
            value={form.first_name}
            onChange={(e) => setForm({ ...form, first_name: e.target.value })}
            error={fields.first_name}
          />
          <TextField
            id="traveler-last-name"
            label={t('profile.traveler_last_name')}
            value={form.last_name}
            onChange={(e) => setForm({ ...form, last_name: e.target.value })}
            error={fields.last_name}
          />
        </div>
        <TextField
          id="traveler-birth-date"
          type="date"
          label={t('profile.traveler_birth_date')}
          value={form.birth_date}
          onChange={(e) => setForm({ ...form, birth_date: e.target.value })}
          error={fields.birth_date}
        />
      </form>
    </Modal>
  )
}

function TravelersSection() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [modal, setModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const query = useQuery({
    queryKey: ['travelers'],
    queryFn: () => authApi.travelers.list(),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => authApi.travelers.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['travelers'] })
      toast.success(t('profile.traveler_deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  return (
    <section className="card profile-section" aria-label={t('profile.travelers_section')}>
      <div className="section-head">
        <h2 className="t-heading" style={{ margin: 0 }}>
          {t('profile.travelers_section')}
        </h2>
        <Button onClick={() => setModal({ traveler: null })}>{t('profile.traveler_add')}</Button>
      </div>
      {query.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 44, marginBottom: 8 }} />
          <Skeleton style={{ height: 44 }} />
        </div>
      )}
      {query.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(query.error).detail}
        </Alert>
      )}
      {query.isSuccess && (query.data ?? []).length === 0 && (
        <p className="t-meta" style={{ margin: 0 }}>
          {t('profile.travelers_empty')}
        </p>
      )}
      {query.isSuccess && (query.data ?? []).length > 0 && (
        <ul className="profile-list">
          {(query.data ?? []).map((traveler) => (
            <li key={traveler.id} className="profile-list__item">
              <div>
                <p className="t-label" style={{ margin: 0 }}>
                  {travelerName(traveler)}
                </p>
                {traveler.birth_date && (
                  <p className="t-meta" style={{ margin: 0 }}>
                    {formatDate(traveler.birth_date)}
                  </p>
                )}
              </div>
              <div className="profile-list__actions">
                <Button
                  variant="ghost"
                  className="btn--small"
                  onClick={() => setModal({ traveler })}
                >
                  {t('profile.edit')}
                </Button>
                <Button
                  variant="danger-ghost"
                  className="btn--small"
                  onClick={() => setDeleteTarget(traveler)}
                >
                  {t('profile.delete')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <TravelerModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        traveler={modal?.traveler ?? null}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('profile.traveler_delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('profile.traveler_delete_confirm_text', {
          name: deleteTarget ? travelerName(deleteTarget) : '',
        })}
      </ConfirmDialog>
    </section>
  )
}

function TemplateModal({ open, onClose, template = null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(template?.id)
  const [name, setName] = useState('')
  const [items, setItems] = useState([])
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open) return
    setFields({})
    setDetail(null)
    setName(template?.name ?? '')
    setItems(
      template?.items?.length
        ? template.items.map((item) => ({
            name: item.name ?? '',
            category: normalizeCategory(item.category),
            is_important: Boolean(item.is_important),
          }))
        : [{ name: '', category: DEFAULT_CATEGORY, is_important: false }],
    )
  }, [open, template])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit
        ? packingApi.updateTemplate(template.id, payload)
        : packingApi.createTemplate(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['packing-templates'] })
      toast.success(t('profile.template_saved'))
      onClose?.()
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const updateItem = (index, patch) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setDetail(null)
    const next = {}
    if (!name.trim()) next.name = t('profile.template_name_required')
    const filled = items.filter((item) => item.name.trim())
    if (filled.length === 0) next.items = t('profile.template_items_required')
    if (Object.keys(next).length) {
      setFields(next)
      return
    }
    setFields({})
    try {
      await mutation.mutateAsync({
        name: name.trim(),
        items: filled.map((item) => ({
          name: item.name.trim(),
          category: normalizeCategory(item.category),
          is_important: Boolean(item.is_important),
        })),
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('profile.template_edit') : t('profile.template_add')}
      wide
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('profile.cancel')}
          </Button>
          <Button type="submit" form="template-form" loading={mutation.isPending}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="template-form" onSubmit={onSubmit} noValidate>
        <TextField
          id="template-name"
          label={t('profile.template_name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fields.name}
        />
        <fieldset className="fieldset">
          <legend className="field__label">{t('profile.template_items')}</legend>
          {fields.items && <p className="field__error t-meta">{fields.items}</p>}
          <ul className="template-items">
            {items.map((item, index) => (
              <li key={index} className="template-items__row">
                <TextField
                  id={`template-item-name-${index}`}
                  label={t('profile.template_item_name')}
                  value={item.name}
                  onChange={(e) => updateItem(index, { name: e.target.value })}
                  className="field--compact"
                />
                <SelectField
                  id={`template-item-category-${index}`}
                  label={t('profile.template_item_category')}
                  value={item.category}
                  onChange={(e) => updateItem(index, { category: e.target.value })}
                  className="field--compact"
                >
                  {PACKING_CATEGORIES.map((category) => (
                    <option key={category.value} value={category.value}>
                      {t(category.key)}
                    </option>
                  ))}
                </SelectField>
                <label className="check-item">
                  <input
                    type="checkbox"
                    checked={item.is_important}
                    onChange={(e) => updateItem(index, { is_important: e.target.checked })}
                  />
                  <span>{t('profile.template_item_important')}</span>
                </label>
                <Button
                  variant="danger-ghost"
                  className="btn--small"
                  aria-label={t('profile.template_remove_item')}
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                >
                  {t('profile.template_remove_item')}
                </Button>
              </li>
            ))}
          </ul>
          <Button
            variant="secondary"
            className="btn--small"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                { name: '', category: DEFAULT_CATEGORY, is_important: false },
              ])
            }
          >
            {t('profile.template_add_item')}
          </Button>
        </fieldset>
      </form>
    </Modal>
  )
}

function TemplatesSection() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [modal, setModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const query = useQuery({
    queryKey: ['packing-templates'],
    queryFn: () => packingApi.listTemplates(),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => packingApi.deleteTemplate(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['packing-templates'] })
      toast.success(t('profile.template_deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const templates = query.data ?? []

  return (
    <section className="card profile-section" aria-label={t('profile.templates_section')}>
      <div className="section-head">
        <h2 className="t-heading" style={{ margin: 0 }}>
          {t('profile.templates_section')}
        </h2>
        <Button onClick={() => setModal({ template: null })}>{t('profile.template_add')}</Button>
      </div>
      {query.isPending && (
        <div role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 72, marginBottom: 8 }} />
          <Skeleton style={{ height: 72 }} />
        </div>
      )}
      {query.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(query.error).detail}
        </Alert>
      )}
      {query.isSuccess && templates.length === 0 && (
        <p className="t-meta" style={{ margin: 0 }}>
          {t('profile.templates_empty')}
        </p>
      )}
      {query.isSuccess && templates.length > 0 && (
        <ul className="profile-list">
          {templates.map((template) => {
            const isSystem = !template.user
            const templateItems = template.items ?? []
            return (
              <li key={template.id} className="profile-list__item profile-list__item--stack">
                <div className="profile-list__head">
                  <div className="profile-list__title">
                    <p className="t-label" style={{ margin: 0 }}>
                      {template.name}
                    </p>
                    {isSystem && <Chip kind="active">{t('profile.template_system')}</Chip>}
                  </div>
                  {!isSystem && (
                    <div className="profile-list__actions">
                      <Button
                        variant="ghost"
                        className="btn--small"
                        onClick={() => setModal({ template })}
                      >
                        {t('profile.edit')}
                      </Button>
                      <Button
                        variant="danger-ghost"
                        className="btn--small"
                        onClick={() => setDeleteTarget(template)}
                      >
                        {t('profile.delete')}
                      </Button>
                    </div>
                  )}
                </div>
                {templateItems.length === 0 ? (
                  <p className="t-meta" style={{ margin: 0 }}>
                    {t('profile.template_items_empty')}
                  </p>
                ) : (
                  <ul className="template-items-preview">
                    {templateItems.map((item) => (
                      <li key={item.id ?? `${template.id}-${item.name}`} className="t-meta">
                        {item.name} · {t(categoryKey(item.category))}
                        {item.is_important ? ` · ${t('profile.template_item_important')}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <TemplateModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        template={modal?.template ?? null}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('profile.template_delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('profile.template_delete_confirm_text', { name: deleteTarget?.name ?? '' })}
      </ConfirmDialog>
    </section>
  )
}

export function ProfilePage() {
  const { t } = useTranslation()
  return (
    <Layout section={t('nav.profile')} maxWidth={960}>
      <h1 className="t-display" style={{ marginTop: 0 }}>
        {t('profile.title')}
      </h1>
      <div className="profile-grid">
        <ProfileForm />
        <NotificationsForm />
        <PushSection />
        <NotificationLog />
        <TravelersSection />
        <TemplatesSection />
      </div>
    </Layout>
  )
}
