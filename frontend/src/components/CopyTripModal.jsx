import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Modal } from './ui/Modal'
import { Button } from './ui/Button'
import { TextField } from './ui/TextField'
import { Alert } from './ui/Alert'
import { tripsApi } from '../api/tripsApi'
import { extractError } from '../api/client'

export function CopyTripModal({ open, onClose, trip }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ start_date: '', end_date: '' })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open) return
    setForm({
      start_date: trip?.start_date ?? '',
      end_date: trip?.end_date ?? '',
    })
    setFields({})
    setDetail(null)
  }, [open, trip])

  const copyMutation = useMutation({
    mutationFn: (payload) => tripsApi.copy(trip.id, payload),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['trips'] })
      toast.success(t('trip.copy_success'))
      onClose?.()
      if (created?.id) navigate(`/trips/${created.id}`)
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
    if (!form.start_date || !form.end_date) {
      next.end_date = t('trip_form.dates_required')
    } else if (form.end_date < form.start_date) {
      next.end_date = t('trip_form.end_before_start')
    }
    if (Object.keys(next).length) {
      setFields(next)
      return
    }
    setFields({})
    try {
      await copyMutation.mutateAsync({
        start_date: form.start_date,
        end_date: form.end_date,
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('trip.copy_modal_title')}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={copyMutation.isPending}>
            {t('trip_form.cancel')}
          </Button>
          <Button type="submit" form="copy-trip-form" loading={copyMutation.isPending}>
            {t('trip.copy_submit')}
          </Button>
        </div>
      }
    >
      <p className="t-body" style={{ marginTop: 0, color: 'var(--color-text-muted)' }}>
        {t('trip.copy_modal_hint')}
      </p>
      {detail && <Alert kind="error" title={detail} />}
      <form id="copy-trip-form" onSubmit={onSubmit} noValidate>
        <div className="form-row">
          <TextField
            id="copy-start"
            type="date"
            label={t('trip.copy_start')}
            value={form.start_date}
            onChange={(e) => setForm({ ...form, start_date: e.target.value })}
            error={fields.start_date}
          />
          <TextField
            id="copy-end"
            type="date"
            label={t('trip.copy_end')}
            value={form.end_date}
            min={form.start_date || undefined}
            onChange={(e) => setForm({ ...form, end_date: e.target.value })}
            error={fields.end_date}
          />
        </div>
      </form>
    </Modal>
  )
}
