import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'
import { TextField } from './ui/TextField'
import { SelectField } from './ui/SelectField'
import { Alert } from './ui/Alert'
import { tripsApi } from '../api/tripsApi'
import { packingApi } from '../api/packingApi'
import { authApi } from '../api/authApi'
import { extractError } from '../api/client'

const EMPTY = {
  title: '',
  start_date: '',
  end_date: '',
  origin: '',
  destination: '',
  travelers: [],
}

function travelerName(traveler) {
  return `${traveler.first_name ?? ''} ${traveler.last_name ?? ''}`.trim()
}

export function TripFormModal({ open, onClose, trip = null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isEdit = Boolean(trip?.id)

  const [form, setForm] = useState(EMPTY)
  const [templateId, setTemplateId] = useState('')
  const [detail, setDetail] = useState(null)
  const [fields, setFields] = useState({})
  const [newTraveler, setNewTraveler] = useState({ first_name: '', last_name: '' })
  const [travelerError, setTravelerError] = useState(null)
  const [addingTraveler, setAddingTraveler] = useState(false)

  useEffect(() => {
    if (!open) return
    setDetail(null)
    setFields({})
    setTemplateId('')
    setTravelerError(null)
    setNewTraveler({ first_name: '', last_name: '' })
    if (trip) {
      setForm({
        title: trip.title ?? '',
        start_date: trip.start_date ?? '',
        end_date: trip.end_date ?? '',
        origin: trip.origin ?? '',
        destination: trip.destination ?? '',
        travelers: Array.isArray(trip.travelers) ? [...trip.travelers] : [],
      })
    } else {
      setForm(EMPTY)
    }
  }, [open, trip])

  const travelersQuery = useQuery({
    queryKey: ['travelers'],
    queryFn: () => authApi.travelers.list(),
    enabled: open,
  })
  const templatesQuery = useQuery({
    queryKey: ['packing-templates'],
    queryFn: () => packingApi.listTemplates(),
    enabled: open && !isEdit,
  })

  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      if (isEdit) return tripsApi.update(trip.id, payload)
      const created = await tripsApi.create(payload)
      if (templateId) {
        const template = (templatesQuery.data ?? []).find((item) => item.id === templateId)
        if (template?.items?.length) {
          await Promise.all(
            template.items.map((item) =>
              packingApi.createItem(created.id, {
                name: item.name,
                category: item.category,
                is_important: Boolean(item.is_important),
                is_packed: false,
              }),
            ),
          )
        }
      }
      return created
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ['trip', trip.id] })
        toast.success(t('trip.edit_success'))
        onClose?.()
      } else {
        queryClient.invalidateQueries({ queryKey: ['trip', saved.id] })
        toast.success(t('home.created'))
        onClose?.()
        navigate(`/trips/${saved.id}`)
      }
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const addTravelerMutation = useMutation({
    mutationFn: (payload) => authApi.travelers.create(payload),
    onSuccess: (traveler) => {
      queryClient.invalidateQueries({ queryKey: ['travelers'] })
      setForm((prev) => ({
        ...prev,
        travelers: prev.travelers.includes(traveler.id)
          ? prev.travelers
          : [...prev.travelers, traveler.id],
      }))
      setNewTraveler({ first_name: '', last_name: '' })
      toast.success(t('profile.traveler_added'))
    },
    onError: (error) => {
      setTravelerError(extractError(error).detail)
    },
  })

  const onAddTraveler = async () => {
    if (!newTraveler.first_name.trim() || !newTraveler.last_name.trim()) {
      setTravelerError(t('trip_form.traveler_name_required'))
      return
    }
    setTravelerError(null)
    setAddingTraveler(true)
    try {
      await addTravelerMutation.mutateAsync({
        first_name: newTraveler.first_name.trim(),
        last_name: newTraveler.last_name.trim(),
        birth_date: null,
      })
    } catch {
      // ошибка уже показана в onError
    } finally {
      setAddingTraveler(false)
    }
  }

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
    if (!form.title.trim()) next.title = t('trip_form.title_required')
    if (!form.start_date || !form.end_date) next.end_date = t('trip_form.dates_required')
    else if (form.end_date < form.start_date) next.end_date = t('trip_form.end_before_start')
    if (!form.origin.trim()) next.origin = t('trip_form.origin_required')
    if (!form.destination.trim()) next.destination = t('trip_form.destination_required')
    return next
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setDetail(null)
    const clientErrors = validate()
    if (Object.keys(clientErrors).length) {
      setFields(clientErrors)
      return
    }
    setFields({})
    try {
      await saveMutation.mutateAsync({
        title: form.title.trim(),
        start_date: form.start_date,
        end_date: form.end_date,
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        travelers: form.travelers,
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  const travelers = travelersQuery.data ?? []
  const templates = templatesQuery.data ?? []

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('trip_form.edit_title') : t('trip_form.create_title')}
      wide
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={saveMutation.isPending}>
            {t('trip_form.cancel')}
          </Button>
          <Button type="submit" form="trip-form" loading={saveMutation.isPending}>
            {isEdit ? t('trip_form.submit_edit') : t('trip_form.submit_create')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="trip-form" onSubmit={onSubmit} noValidate>
        <TextField
          id="trip-title"
          label={t('trip_form.title')}
          placeholder={t('trip_form.title_ph')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          error={fields.title}
        />
        <div className="form-row">
          <TextField
            id="trip-start"
            type="date"
            label={t('trip_form.start_date')}
            value={form.start_date}
            onChange={(e) => setForm({ ...form, start_date: e.target.value })}
            error={fields.start_date}
          />
          <TextField
            id="trip-end"
            type="date"
            label={t('trip_form.end_date')}
            value={form.end_date}
            min={form.start_date || undefined}
            onChange={(e) => setForm({ ...form, end_date: e.target.value })}
            error={fields.end_date}
            hint={t('trip_form.hint_days')}
          />
        </div>
        <div className="form-row">
          <TextField
            id="trip-origin"
            label={t('trip_form.origin')}
            placeholder={t('trip_form.origin_ph')}
            value={form.origin}
            onChange={(e) => setForm({ ...form, origin: e.target.value })}
            error={fields.origin}
          />
          <TextField
            id="trip-destination"
            label={t('trip_form.destination')}
            placeholder={t('trip_form.destination_ph')}
            value={form.destination}
            onChange={(e) => setForm({ ...form, destination: e.target.value })}
            error={fields.destination}
          />
        </div>

        {!isEdit && (
          <SelectField
            id="trip-template"
            label={t('trip_form.packing_template')}
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            hint={t('trip_form.template_hint')}
            error={fields.packing_template_id}
          >
            <option value="">{t('trip_form.no_template')}</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </SelectField>
        )}

        <fieldset className="fieldset">
          <legend className="field__label">{t('trip_form.travelers')}</legend>
          {travelers.length === 0 ? (
            <p className="t-meta" style={{ marginTop: 0 }}>
              {t('trip_form.no_travelers')}
            </p>
          ) : (
            <div className="check-list">
              {travelers.map((traveler) => (
                <label key={traveler.id} className="check-item">
                  <input
                    type="checkbox"
                    checked={form.travelers.includes(traveler.id)}
                    onChange={() => toggleTraveler(traveler.id)}
                  />
                  <span>{travelerName(traveler)}</span>
                </label>
              ))}
            </div>
          )}
          {fields.travelers && <p className="field__error t-meta">{fields.travelers}</p>}
        </fieldset>

        <div className="inline-add">
          <p className="t-label" style={{ margin: '0 0 var(--space-2)' }}>
            {t('trip_form.add_traveler')}
          </p>
          {travelerError && <Alert kind="error" title={travelerError} />}
          <div className="inline-add__row">
            <TextField
              id="new-traveler-first"
              label={t('trip_form.first_name')}
              value={newTraveler.first_name}
              onChange={(e) => setNewTraveler({ ...newTraveler, first_name: e.target.value })}
              className="field--compact"
            />
            <TextField
              id="new-traveler-last"
              label={t('trip_form.last_name')}
              value={newTraveler.last_name}
              onChange={(e) => setNewTraveler({ ...newTraveler, last_name: e.target.value })}
              className="field--compact"
            />
            <Button
              variant="secondary"
              onClick={onAddTraveler}
              loading={addingTraveler}
              className="inline-add__btn"
            >
              {t('trip_form.add_traveler_submit')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
