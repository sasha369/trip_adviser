import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Alert'
import { TicketStatusChip } from '../../components/ui/Chip'
import { Icon } from '../../components/ui/Icon'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { TextField } from '../../components/ui/TextField'
import { TextAreaField } from '../../components/ui/TextAreaField'
import { SelectField } from '../../components/ui/SelectField'
import { Skeleton } from '../../components/ui/Skeleton'
import { ticketsApi } from '../../api/ticketsApi'
import { tripsApi } from '../../api/tripsApi'
import { authApi } from '../../api/authApi'
import { extractError } from '../../api/client'
import {
  diffMinutes,
  formatDate,
  formatDateTime,
  fromInputDateTime,
  isWithinDays,
  toInputDateTime,
} from '../../utils/date'

const TRANSPORT_KEYS = {
  plane: 'tickets.transport_plane',
  train: 'tickets.transport_train',
  bus: 'tickets.transport_bus',
  car: 'tickets.transport_car',
}

const STATUS_KEYS = {
  required: 'tickets.status_required',
  booked: 'tickets.status_booked',
  purchased: 'tickets.status_purchased',
}

const STATUS_TRANSITIONS = {
  required: ['booked', 'purchased'],
  booked: ['required', 'purchased'],
  purchased: ['booked'],
}

const REQUIRED_FIELDS = [
  'transport_type',
  'departure_at',
  'arrival_at',
  'origin_point',
  'destination_point',
  'route_number',
  'seat',
]

const EMPTY_FORM = {
  groupMode: 'new:outbound',
  transport_type: 'train',
  departure_at: '',
  arrival_at: '',
  origin_point: '',
  destination_point: '',
  route_number: '',
  seat: '',
  status: 'required',
  ticket_file_link: '',
  travelers: [],
  for_all_travelers: false,
}

function ticketRoute(ticket, t) {
  return t('tickets.route_back', {
    origin: ticket.origin_point || '—',
    destination: ticket.destination_point || '—',
  })
}

function TicketFormModal({
  open,
  onClose,
  trip,
  ticket = null,
  initial = null,
  initialAlert = null,
  groups = [],
  travelers = [],
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(ticket?.id)
  const [form, setForm] = useState(EMPTY_FORM)
  const [fields, setFields] = useState({})
  const [alert, setAlert] = useState(null)

  useEffect(() => {
    if (!open) return
    setFields({})
    setAlert(initialAlert ? { title: initialAlert } : null)
    if (ticket) {
      setForm({
        ...EMPTY_FORM,
        groupMode: `group:${ticket.group}`,
        transport_type: ticket.transport_type ?? 'train',
        departure_at: toInputDateTime(ticket.departure_at),
        arrival_at: toInputDateTime(ticket.arrival_at),
        origin_point: ticket.origin_point ?? '',
        destination_point: ticket.destination_point ?? '',
        route_number: ticket.route_number ?? '',
        seat: ticket.seat ?? '',
        status: ticket.status ?? 'required',
        ticket_file_link: ticket.ticket_file_link ?? '',
        travelers: Array.isArray(ticket.travelers) ? [...ticket.travelers] : [],
        for_all_travelers: false,
      })
      return
    }
    if (initial) {
      setForm({
        ...EMPTY_FORM,
        ...initial,
        groupMode: initial.groupMode ?? 'new:outbound',
        travelers: Array.isArray(initial.travelers) ? initial.travelers : [],
      })
      return
    }
    setForm(EMPTY_FORM)
  }, [open, ticket, initial, initialAlert])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit ? ticketsApi.update(ticket.id, payload) : ticketsApi.create(trip.id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'tickets'] })
      toast.success(isEdit ? t('tickets.updated') : t('tickets.added'))
      onClose?.()
    },
    onError: (error) => {
      const normalized = extractError(error)
      const mapField = (key, value) => {
        if (value.includes('outside_trip_dates')) {
          return t('tickets.dates_outside_hint', {
            start: formatDate(trip.start_date),
            end: formatDate(trip.end_date),
          })
        }
        if (value.includes('connection_gap')) return t('tickets.connection_min')
        if (value.includes('required')) return t('tickets.required_field')
        return value
      }
      const nextFields = {}
      for (const [key, value] of Object.entries(normalized.fields ?? {})) {
        nextFields[key] = mapField(key, String(value))
      }
      setFields(nextFields)
      if (normalized.code === 'connection_gap') {
        setAlert({
          kind: 'error',
          title: t('tickets.connection_error_title'),
          text: `${normalized.detail}. ${t('tickets.connection_min')}`,
        })
      } else if (normalized.code === 'ticket_dates_outside') {
        setAlert({
          kind: 'error',
          title: t('tickets.dates_error_title'),
          text: t('tickets.dates_outside_hint', {
            start: formatDate(trip.start_date),
            end: formatDate(trip.end_date),
          }),
        })
      } else {
        setAlert({ kind: 'error', title: normalized.detail })
      }
    },
  })

  const statusOptions = useMemo(() => {
    if (!isEdit) return Object.keys(STATUS_KEYS)
    const allowed = STATUS_TRANSITIONS[ticket.status] ?? []
    return [ticket.status, ...allowed]
  }, [isEdit, ticket])

  const toggleTraveler = (id) => {
    setForm((prev) => ({
      ...prev,
      travelers: prev.travelers.includes(id)
        ? prev.travelers.filter((item) => item !== id)
        : [...prev.travelers, id],
    }))
  }

  const validate = () => {
    const next = {}
    if (!form.departure_at) next.departure_at = t('tickets.required_field')
    if (!form.arrival_at) next.arrival_at = t('tickets.required_field')
    if (form.departure_at && form.arrival_at && form.arrival_at <= form.departure_at) {
      next.arrival_at = t('tickets.arrival_after_departure')
    }
    if (form.departure_at) {
      const datePart = form.departure_at.slice(0, 10)
      if (datePart < trip.start_date || datePart > trip.end_date) {
        next.departure_at = t('tickets.dates_outside_hint', {
          start: formatDate(trip.start_date),
          end: formatDate(trip.end_date),
        })
      }
    }
    if (!form.origin_point.trim()) next.origin_point = t('tickets.required_field')
    if (!form.destination_point.trim()) next.destination_point = t('tickets.required_field')
    if (!form.route_number.trim()) next.route_number = t('tickets.required_field')
    if (!form.seat.trim()) next.seat = t('tickets.required_field')
    return next
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setAlert(null)
    const clientErrors = validate()
    if (Object.keys(clientErrors).length) {
      setFields(clientErrors)
      return
    }
    setFields({})
    const payload = {
      transport_type: form.transport_type,
      departure_at: fromInputDateTime(form.departure_at),
      arrival_at: fromInputDateTime(form.arrival_at),
      origin_point: form.origin_point.trim(),
      destination_point: form.destination_point.trim(),
      route_number: form.route_number.trim(),
      seat: form.seat.trim(),
      status: form.status,
      ticket_file_link: form.ticket_file_link.trim() || null,
    }
    if (isEdit) {
      payload.group = form.groupMode.startsWith('group:')
        ? form.groupMode.slice('group:'.length)
        : ticket.group
      payload.travelers = form.travelers
    } else if (form.groupMode.startsWith('group:')) {
      payload.group = form.groupMode.slice('group:'.length)
    } else {
      payload.direction = form.groupMode.slice('new:'.length)
    }
    if (!isEdit) {
      if (form.for_all_travelers) {
        payload.for_all_travelers = true
      } else {
        payload.travelers = form.travelers
      }
    }
    try {
      await mutation.mutateAsync(payload)
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('tickets.edit_ticket') : t('tickets.new_ticket')}
      wide
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('tickets.cancel')}
          </Button>
          <Button type="submit" form="ticket-form" loading={mutation.isPending}>
            {isEdit ? t('tickets.submit_save') : t('tickets.submit_add')}
          </Button>
        </div>
      }
    >
      {alert && (
        <Alert kind={alert.kind ?? 'error'} title={alert.title}>
          {alert.text}
        </Alert>
      )}
      <form id="ticket-form" onSubmit={onSubmit} noValidate>
        <div className="form-row">
          <SelectField
            id="ticket-group"
            label={t('tickets.chain_select')}
            value={form.groupMode}
            onChange={(e) => setForm({ ...form, groupMode: e.target.value })}
            error={fields.group}
          >
            {!isEdit && (
              <>
                <option value="new:outbound">{t('tickets.chain_new_outbound')}</option>
                <option value="new:return">{t('tickets.chain_new_return')}</option>
                <option value="new:layover">{t('tickets.chain_new_layover')}</option>
              </>
            )}
            {groups.map((group, index) => (
              <option key={group.id} value={`group:${group.id}`}>
                {t('tickets.chain_existing', { n: index + 1 })}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="ticket-transport"
            label={t('tickets.transport_type')}
            value={form.transport_type}
            onChange={(e) => setForm({ ...form, transport_type: e.target.value })}
            error={fields.transport_type}
          >
            {Object.entries(TRANSPORT_KEYS).map(([value, key]) => (
              <option key={value} value={value}>
                {t(key)}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="form-row">
          <TextField
            id="ticket-departure"
            type="datetime-local"
            label={t('tickets.departure')}
            value={form.departure_at}
            onChange={(e) => setForm({ ...form, departure_at: e.target.value })}
            error={fields.departure_at}
          />
          <TextField
            id="ticket-arrival"
            type="datetime-local"
            label={t('tickets.arrival')}
            value={form.arrival_at}
            onChange={(e) => setForm({ ...form, arrival_at: e.target.value })}
            error={fields.arrival_at}
          />
        </div>
        <div className="form-row">
          <TextField
            id="ticket-origin"
            label={t('tickets.origin_point')}
            value={form.origin_point}
            onChange={(e) => setForm({ ...form, origin_point: e.target.value })}
            error={fields.origin_point}
          />
          <TextField
            id="ticket-destination"
            label={t('tickets.destination_point')}
            value={form.destination_point}
            onChange={(e) => setForm({ ...form, destination_point: e.target.value })}
            error={fields.destination_point}
          />
        </div>
        <div className="form-row">
          <TextField
            id="ticket-route-number"
            label={t('tickets.route_number')}
            value={form.route_number}
            onChange={(e) => setForm({ ...form, route_number: e.target.value })}
            error={fields.route_number}
          />
          <TextField
            id="ticket-seat"
            label={t('tickets.seat')}
            value={form.seat}
            onChange={(e) => setForm({ ...form, seat: e.target.value })}
            error={fields.seat}
          />
        </div>
        <div className="form-row">
          <SelectField
            id="ticket-status"
            label={t('tickets.status')}
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
            error={fields.status}
          >
            {statusOptions.map((value) => (
              <option key={value} value={value}>
                {t(STATUS_KEYS[value] ?? value)}
              </option>
            ))}
          </SelectField>
          <TextField
            id="ticket-link"
            type="url"
            label={t('tickets.ticket_link')}
            value={form.ticket_file_link}
            onChange={(e) => setForm({ ...form, ticket_file_link: e.target.value })}
            error={fields.ticket_file_link}
          />
        </div>

        <fieldset className="fieldset">
          <legend className="field__label">{t('tickets.travelers')}</legend>
          {!isEdit && (
            <label className="check-item">
              <input
                type="checkbox"
                checked={form.for_all_travelers}
                onChange={(e) => setForm({ ...form, for_all_travelers: e.target.checked })}
              />
              <span>{t('tickets.for_all_travelers')}</span>
            </label>
          )}
          {travelers.length === 0 ? (
            <p className="t-meta" style={{ margin: 0 }}>
              {t('tickets.travelers_none')}
            </p>
          ) : (
            <div className="check-list">
              {travelers.map((traveler) => (
                <label key={traveler.id} className="check-item">
                  <input
                    type="checkbox"
                    checked={form.travelers.includes(traveler.id)}
                    disabled={!isEdit && form.for_all_travelers}
                    onChange={() => toggleTraveler(traveler.id)}
                  />
                  <span>
                    {`${traveler.first_name ?? ''} ${traveler.last_name ?? ''}`.trim()}
                  </span>
                </label>
              ))}
            </div>
          )}
          {fields.travelers && <p className="field__error t-meta">{fields.travelers}</p>}
        </fieldset>
      </form>
    </Modal>
  )
}

function RouteOptionsCard({ tripId, trip }) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['trip', tripId, 'route-options'],
    queryFn: () => tripsApi.routeOptions(tripId),
    staleTime: 60000,
  })

  if (query.isPending) return null
  if (query.isError) return null
  const data = query.data

  return (
    <section className="card route-options" aria-label={t('tickets.route_title')}>
      <div className="route-options__head">
        <h2 className="t-heading" style={{ margin: 0 }}>
          {t('tickets.route_title')}
        </h2>
        <p className="t-meta" style={{ margin: 0 }}>
          {t('home.route', { origin: trip.origin, destination: trip.destination })}
        </p>
      </div>
      <div className="route-options__links">
        {(data.options ?? []).map((option) => (
          <a
            key={option.transport}
            className="btn btn--secondary btn--small"
            href={option.search_url}
            target="_blank"
            rel="noreferrer"
          >
            {t('tickets.buy_link')} · {t(TRANSPORT_KEYS[option.transport] ?? option.transport)}
          </a>
        ))}
        {data.map_url && (
          <a
            className="btn btn--ghost btn--small"
            href={data.map_url}
            target="_blank"
            rel="noreferrer"
          >
            {t('tickets.route_map')}
          </a>
        )}
      </div>
    </section>
  )
}

function draftPayloadFromResult(result) {
  return {
    groupMode: 'new:outbound',
    transport_type: TRANSPORT_KEYS[result.transport_type] ? result.transport_type : 'train',
    departure_at: toInputDateTime(result.departure_at),
    arrival_at: toInputDateTime(result.arrival_at),
    origin_point: result.origin_point ?? '',
    destination_point: result.destination_point ?? '',
    route_number: result.route_number ?? '',
    seat: result.seat ?? '',
    status: 'required',
    ticket_file_link: '',
    travelers: [],
    for_all_travelers: false,
  }
}

function isDraftComplete(result) {
  if (!result) return false
  if (!TRANSPORT_KEYS[result.transport_type]) return false
  for (const field of REQUIRED_FIELDS) {
    if (field === 'transport_type') continue
    if (!result[field]) return false
  }
  return String(result.arrival_at) > String(result.departure_at)
}

function TicketsAutofill({ trip, onOpenDraft }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState('text')
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [clientError, setClientError] = useState(null)
  const [taskId, setTaskId] = useState(null)
  const [saveError, setSaveError] = useState(null)

  const extractMutation = useMutation({
    mutationFn: () => ticketsApi.extract(mode === 'file' ? { file } : { text: text.trim() }),
    onSuccess: (data) => {
      setSaveError(null)
      setClientError(null)
      setTaskId(data.task_id)
    },
    onError: (error) => setClientError(extractError(error).detail),
  })

  const resultQuery = useQuery({
    queryKey: ['ticket-extract', taskId],
    queryFn: () => ticketsApi.extractResult(taskId),
    enabled: Boolean(taskId),
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'ready' || status === 'failed' ? false : 600
    },
  })

  const confirmMutation = useMutation({
    mutationFn: (result) =>
      ticketsApi.create(trip.id, {
        direction: 'outbound',
        transport_type: result.transport_type,
        departure_at: fromInputDateTime(toInputDateTime(result.departure_at)),
        arrival_at: fromInputDateTime(toInputDateTime(result.arrival_at)),
        origin_point: result.origin_point,
        destination_point: result.destination_point,
        route_number: result.route_number,
        seat: result.seat,
        status: 'required',
        travelers: [],
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'tickets'] })
      toast.success(t('tickets.added'))
      setTaskId(null)
      setText('')
      setFile(null)
      setSaveError(null)
    },
    onError: (error) => {
      const normalized = extractError(error)
      setSaveError(normalized.detail)
    },
  })

  const onFileChange = (event) => {
    const nextFile = event.target.files?.[0] ?? null
    setClientError(null)
    if (!nextFile) {
      setFile(null)
      return
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      setClientError(t('tickets.autofill_file_too_big'))
      setFile(null)
      event.target.value = ''
      return
    }
    const typeOk =
      ['image/jpeg', 'image/png', 'application/pdf'].includes(nextFile.type) ||
      /\.(jpe?g|png|pdf)$/i.test(nextFile.name ?? '')
    if (!typeOk) {
      setClientError(t('tickets.autofill_file_bad_type'))
      setFile(null)
      event.target.value = ''
      return
    }
    setFile(nextFile)
  }

  const onExtract = async (event) => {
    event.preventDefault()
    setClientError(null)
    setSaveError(null)
    if (mode === 'text' && !text.trim()) {
      setClientError(t('tickets.autofill_need_input'))
      return
    }
    if (mode === 'file' && !file) {
      setClientError(t('tickets.autofill_need_input'))
      return
    }
    try {
      await extractMutation.mutateAsync()
    } catch {
      // ошибка уже показана в onError
    }
  }

  const onConfirmDraft = () => {
    const result = resultQuery.data?.result
    if (!result) return
    if (isDraftComplete(result)) {
      confirmMutation.mutate(result)
    } else {
      onOpenDraft(draftPayloadFromResult(result))
    }
  }

  const data = resultQuery.data
  const processing = taskId && (!data || !['ready', 'failed'].includes(data.status))
  const draft = data?.status === 'ready' ? data.result : null

  return (
    <section className="card autofill" aria-label={t('tickets.autofill_title')}>
      <h2 className="t-heading" style={{ marginTop: 0 }}>
        {t('tickets.autofill_title')}
      </h2>
      <p className="t-meta">{t('tickets.autofill_hint')}</p>

      <div className="tabs autofill__modes" role="tablist" aria-label={t('tickets.autofill_title')}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'text'}
          className={`tab ${mode === 'text' ? 'tab--active' : ''}`}
          onClick={() => {
            setMode('text')
            setClientError(null)
          }}
        >
          {t('tickets.autofill_mode_text')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'file'}
          className={`tab ${mode === 'file' ? 'tab--active' : ''}`}
          onClick={() => {
            setMode('file')
            setClientError(null)
          }}
        >
          {t('tickets.autofill_mode_file')}
        </button>
      </div>

      {clientError && <Alert kind="error" title={clientError} />}

      <form onSubmit={onExtract} noValidate>
        {mode === 'text' ? (
          <TextAreaField
            id="autofill-text"
            label={t('tickets.autofill_text_label')}
            placeholder={t('tickets.autofill_text_ph')}
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        ) : (
          <div className="field">
            <label className="field__label" htmlFor="autofill-file">
              {t('tickets.autofill_file_label')}
            </label>
            <input
              id="autofill-file"
              type="file"
              className="field__input field__file"
              accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
              onChange={onFileChange}
            />
            <p className="t-meta">{t('tickets.autofill_file_hint')}</p>
          </div>
        )}
        <Button type="submit" loading={extractMutation.isPending || Boolean(processing)}>
          {processing ? t('tickets.autofill_processing') : t('tickets.autofill_submit')}
        </Button>
      </form>

      {data?.status === 'failed' && (
        <Alert kind="error" title={t('tickets.autofill_failed')}>
          {data.detail}
        </Alert>
      )}

      {draft && (
        <div className="draft card">
          <h3 className="t-heading" style={{ marginTop: 0 }}>
            {t('tickets.draft_title')}
          </h3>
          <p className="t-meta">{t('tickets.draft_hint')}</p>
          {saveError && <Alert kind="error" title={saveError} />}
          <dl className="draft__list">
            <div>
              <dt className="t-meta">{t('tickets.transport_type')}</dt>
              <dd className="t-label">
                {draft.transport_type
                  ? t(TRANSPORT_KEYS[draft.transport_type] ?? draft.transport_type)
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.departure')}</dt>
              <dd className="t-label">{draft.departure_at ? formatDateTime(draft.departure_at) : '—'}</dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.arrival')}</dt>
              <dd className="t-label">{draft.arrival_at ? formatDateTime(draft.arrival_at) : '—'}</dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.origin_point')}</dt>
              <dd className="t-label">{draft.origin_point || '—'}</dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.destination_point')}</dt>
              <dd className="t-label">{draft.destination_point || '—'}</dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.route_number')}</dt>
              <dd className="t-label">{draft.route_number || '—'}</dd>
            </div>
            <div>
              <dt className="t-meta">{t('tickets.seat')}</dt>
              <dd className="t-label">{draft.seat || '—'}</dd>
            </div>
          </dl>
          {Array.isArray(draft.warnings) && draft.warnings.length > 0 && (
            <Alert kind="warning" title={t('tickets.warnings_title')}>
              <ul className="plain-list">
                {draft.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Alert>
          )}
          <div className="draft__actions">
            <Button onClick={onConfirmDraft} loading={confirmMutation.isPending}>
              {t('tickets.draft_confirm')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => onOpenDraft(draftPayloadFromResult(draft))}
            >
              {t('tickets.draft_edit_manually')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

function TicketRow({
  ticket,
  chain,
  index,
  travelersById,
  onEdit,
  onDelete,
  onStatusChange,
  onReorder,
  invalid,
}) {
  const { t } = useTranslation()
  const allowedStatuses = [ticket.status, ...(STATUS_TRANSITIONS[ticket.status] ?? [])]
  const travelerNames = (ticket.travelers ?? [])
    .map((id) => {
      const traveler = travelersById[id]
      if (!traveler) return null
      return `${traveler.first_name ?? ''} ${traveler.last_name ?? ''}`.trim()
    })
    .filter(Boolean)

  return (
    <li className={['ticket', invalid && 'ticket--invalid'].filter(Boolean).join(' ')}>
      <div className="ticket__main">
        <div className="ticket__head">
          <span className="chip chip--planned t-label">
            {t(TRANSPORT_KEYS[ticket.transport_type] ?? ticket.transport_type)}
          </span>
          <span className="t-label ticket__number">{ticket.route_number}</span>
          <TicketStatusChip status={ticket.status} />
        </div>
        <p className="t-label ticket__route">{ticketRoute(ticket, t)}</p>
        <p className="t-meta ticket__times">
          {formatDateTime(ticket.departure_at)} → {formatDateTime(ticket.arrival_at)}
        </p>
        <p className="t-meta ticket__meta">
          {t('tickets.seat')}: {ticket.seat} · {t('tickets.travelers')}:{' '}
          {travelerNames.length ? travelerNames.join(', ') : t('tickets.travelers_none')}
        </p>
        {ticket.ticket_file_link && (
          <a href={ticket.ticket_file_link} target="_blank" rel="noreferrer" className="t-meta">
            {t('tickets.ticket_link')}
          </a>
        )}
      </div>
      <div className="ticket__side">
        <SelectField
          id={`ticket-status-${ticket.id}`}
          label={t('tickets.status')}
          className="field--compact"
          value={ticket.status}
          onChange={(e) => {
            if (e.target.value !== ticket.status) onStatusChange(ticket, e.target.value)
          }}
        >
          {allowedStatuses.map((value) => (
            <option key={value} value={value}>
              {t(STATUS_KEYS[value] ?? value)}
            </option>
          ))}
        </SelectField>
        <div className="ticket__actions">
          <Button
            variant="ghost"
            className="btn--small"
            disabled={index === 0}
            aria-label={t('tickets.move_up')}
            onClick={() => onReorder(ticket, chain[index - 1], 'up')}
          >
            <Icon name="arrowUp" size={14} />
            {t('tickets.move_up')}
          </Button>
          <Button
            variant="ghost"
            className="btn--small"
            disabled={index === chain.length - 1}
            aria-label={t('tickets.move_down')}
            onClick={() => onReorder(ticket, chain[index + 1], 'down')}
          >
            <Icon name="arrowDown" size={14} />
            {t('tickets.move_down')}
          </Button>
          <Button variant="ghost" className="btn--small" onClick={() => onEdit(ticket)}>
            {t('tickets.edit')}
          </Button>
          <Button variant="danger-ghost" className="btn--small" onClick={() => onDelete(ticket)}>
            {t('tickets.delete')}
          </Button>
        </div>
      </div>
    </li>
  )
}

function ConnectionInfo({ prev, next, gap }) {
  const { t } = useTranslation()
  if (gap >= 30) {
    const hours = Math.floor(gap / 60)
    const minutes = gap % 60
    return (
      <li className="ticket-connection ticket-connection--ok t-meta" role="status">
        <Icon name="check" size={14} />
        {gap >= 60
          ? t('tickets.connection_ok_hours', { hours, minutes })
          : t('tickets.connection_ok', { minutes: gap })}
      </li>
    )
  }
  const from = prev.route_number || ticketRoute(prev, t)
  const to = next.route_number || ticketRoute(next, t)
  return (
    <li className="ticket-connection ticket-connection--bad">
      <Alert kind="error" title={t('tickets.connection_error_title')}>
        {t('tickets.connection_bad', { minutes: gap, from, to })}
      </Alert>
    </li>
  )
}

export function TicketsTab({ trip }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [formModal, setFormModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const ticketsQuery = useQuery({
    queryKey: ['trip', trip.id, 'tickets'],
    queryFn: () => ticketsApi.list(trip.id),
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

  const tickets = ticketsQuery.data ?? []

  const chains = useMemo(() => {
    const map = new Map()
    for (const ticket of tickets) {
      const key = ticket.group ?? 'ungrouped'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(ticket)
    }
    const list = [...map.entries()].map(([id, items]) => ({
      id,
      tickets: [...items].sort(
        (a, b) =>
          (a.order ?? 0) - (b.order ?? 0) ||
          String(a.departure_at).localeCompare(String(b.departure_at)) ||
          String(a.id).localeCompare(String(b.id)),
      ),
    }))
    list.sort((a, b) =>
      String(a.tickets[0]?.departure_at ?? '').localeCompare(
        String(b.tickets[0]?.departure_at ?? ''),
      ),
    )
    return list
  }, [tickets])

  const statusMutation = useMutation({
    mutationFn: ({ ticketId, status }) => ticketsApi.update(ticketId, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'tickets'] })
      toast.success(t('tickets.status_updated'))
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const reorderMutation = useMutation({
    mutationFn: ({ ticketId, order }) => ticketsApi.update(ticketId, { order }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'tickets'] })
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const deleteMutation = useMutation({
    mutationFn: (ticketId) => ticketsApi.remove(ticketId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'tickets'] })
      toast.success(t('tickets.deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const onReorder = (ticket, neighbor, direction) => {
    if (!neighbor) return
    if (direction === 'up') {
      reorderMutation.mutate({ ticketId: neighbor.id, order: (ticket.order ?? 0) + 1 })
    } else {
      reorderMutation.mutate({ ticketId: ticket.id, order: (neighbor.order ?? 0) + 1 })
    }
  }

  const buyingSoon =
    isWithinDays(trip.start_date, 14) && tickets.some((ticket) => ticket.status === 'required')

  const groupsForForm = chains.map((chain) => ({ id: chain.id, tickets: chain.tickets }))

  return (
    <div className="tickets-tab">
      {buyingSoon && (
        <Alert kind="warning" title={t('tickets.buying_soon_title')}>
          {t('tickets.buying_soon_text')}
        </Alert>
      )}

      <RouteOptionsCard tripId={trip.id} trip={trip} />

      <TicketsAutofill
        trip={trip}
        onOpenDraft={(initial) => setFormModal({ ticket: null, initial, alert: null })}
      />

      <div className="section-head">
        <h2 className="t-heading" style={{ margin: 0 }}>
          {t('tickets.title')}
        </h2>
        <Button onClick={() => setFormModal({ ticket: null, initial: null, alert: null })}>
          {t('tickets.add_ticket')}
        </Button>
      </div>

      {ticketsQuery.isPending && (
        <div className="stack" role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 96 }} />
          <Skeleton style={{ height: 96 }} />
        </div>
      )}

      {ticketsQuery.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => ticketsQuery.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(ticketsQuery.error).detail}
        </Alert>
      )}

      {ticketsQuery.isSuccess && chains.length === 0 && (
        <div className="card empty-state">
          <h3 className="t-heading" style={{ margin: 0 }}>
            {t('tickets.empty_title')}
          </h3>
          <p className="t-body" style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            {t('tickets.empty_hint')}
          </p>
          <Button onClick={() => setFormModal({ ticket: null, initial: null, alert: null })}>
            {t('tickets.add_ticket')}
          </Button>
        </div>
      )}

      {chains.map((chain, chainIndex) => {
        const invalidIds = new Set()
        const gaps = []
        for (let i = 0; i < chain.tickets.length - 1; i += 1) {
          const gap = diffMinutes(chain.tickets[i].arrival_at, chain.tickets[i + 1].departure_at)
          gaps.push(gap)
          if (gap < 30) {
            invalidIds.add(chain.tickets[i].id)
            invalidIds.add(chain.tickets[i + 1].id)
          }
        }
        return (
          <section
            key={chain.id}
            className="card ticket-chain"
            aria-label={t('tickets.chain_label', { n: chainIndex + 1 })}
          >
            <header className="ticket-chain__head">
              <h3 className="t-heading" style={{ margin: 0 }}>
                {t('tickets.chain_label', { n: chainIndex + 1 })}
              </h3>
              <span className="t-meta ticket-chain__count">{chain.tickets.length}</span>
            </header>
            <ol className="ticket-chain__list">
              {chain.tickets.map((ticket, index) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  chain={chain.tickets}
                  index={index}
                  travelersById={travelersById}
                  invalid={invalidIds.has(ticket.id)}
                  onEdit={(item) =>
                    setFormModal({ ticket: item, initial: null, alert: null })
                  }
                  onDelete={setDeleteTarget}
                  onStatusChange={(item, status) =>
                    statusMutation.mutate({ ticketId: item.id, status })
                  }
                  onReorder={onReorder}
                />
              ))}
              {chain.tickets.slice(0, -1).map((ticket, index) => (
                <ConnectionInfo
                  key={`connection-${ticket.id}`}
                  prev={ticket}
                  next={chain.tickets[index + 1]}
                  gap={gaps[index]}
                />
              ))}
            </ol>
          </section>
        )
      })}

      <TicketFormModal
        open={Boolean(formModal)}
        onClose={() => setFormModal(null)}
        trip={trip}
        ticket={formModal?.ticket ?? null}
        initial={formModal?.initial ?? null}
        initialAlert={formModal?.alert ?? null}
        groups={groupsForForm}
        travelers={travelersQuery.data ?? []}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('tickets.delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('tickets.delete_confirm_text', {
          route: deleteTarget ? ticketRoute(deleteTarget, t) : '',
        })}
      </ConfirmDialog>
    </div>
  )
}
