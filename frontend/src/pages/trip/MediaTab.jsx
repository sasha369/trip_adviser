import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Alert'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField } from '../../components/ui/SelectField'
import { Skeleton } from '../../components/ui/Skeleton'
import { mediaApi } from '../../api/mediaApi'
import { extractError } from '../../api/client'
import { formatDateLong } from '../../utils/date'
import { formatBytes, mediaUrl } from '../../utils/media'

const MAX_SIZE = 50 * 1024 * 1024

function isAllowedFile(file) {
  const allowedMimes = ['image/jpeg', 'image/png', 'video/mp4']
  const allowedExt = /\.(jpe?g|png|mp4)$/i
  if (file.type) return allowedMimes.includes(file.type)
  return allowedExt.test(file.name ?? '')
}

export function MediaTab({ trip }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const fileInputRef = useRef(null)
  const [file, setFile] = useState(null)
  const [dayId, setDayId] = useState('')
  const [goalId, setGoalId] = useState('')
  const [percent, setPercent] = useState(0)
  const [clientError, setClientError] = useState(null)
  const [serverError, setServerError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const days = useMemo(
    () => [...(trip.days ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date))),
    [trip.days],
  )

  const goalsForDay = useMemo(() => {
    if (!dayId) return []
    const day = days.find((item) => item.id === dayId)
    return day?.goals ?? []
  }, [dayId, days])

  const mediaQuery = useQuery({
    queryKey: ['trip', trip.id, 'media'],
    queryFn: () => mediaApi.list(trip.id),
  })

  const groups = mediaQuery.data ?? []
  const totalItems = groups.reduce((sum, group) => sum + (group.items?.length ?? 0), 0)

  const uploadMutation = useMutation({
    mutationFn: () =>
      mediaApi.upload(trip.id, {
        file,
        day: dayId || undefined,
        goal: goalId || undefined,
        onUploadProgress: setPercent,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'media'] })
      const kind = created?.kind ?? (file?.type?.startsWith('video/') ? 'video' : 'photo')
      toast.success(kind === 'video' ? t('media.uploaded_video') : t('media.uploaded_photo'))
      setFile(null)
      setDayId('')
      setGoalId('')
      setPercent(0)
      setClientError(null)
      setServerError(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    },
    onError: (error) => {
      setPercent(0)
      const normalized = extractError(error)
      setServerError(normalized.fields?.original_path || normalized.detail)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (mediaId) => mediaApi.remove(mediaId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'media'] })
      toast.success(t('media.deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const onFileChange = (event) => {
    const nextFile = event.target.files?.[0] ?? null
    setClientError(null)
    setServerError(null)
    if (!nextFile) {
      setFile(null)
      return
    }
    if (nextFile.size > MAX_SIZE) {
      setClientError(t('media.file_too_big'))
      setFile(null)
      event.target.value = ''
      return
    }
    if (!isAllowedFile(nextFile)) {
      setClientError(t('media.bad_type'))
      setFile(null)
      event.target.value = ''
      return
    }
    setFile(nextFile)
  }

  const onDayChange = (value) => {
    setDayId(value)
    if (!value) {
      setGoalId('')
      return
    }
    const day = days.find((item) => item.id === value)
    if (goalId && !(day?.goals ?? []).some((goal) => goal.id === goalId)) {
      setGoalId('')
    }
  }

  const onUpload = async (event) => {
    event.preventDefault()
    setClientError(null)
    setServerError(null)
    if (!file) {
      setClientError(t('media.select_file'))
      return
    }
    setPercent(0)
    try {
      await uploadMutation.mutateAsync()
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <div className="media-tab">
      <section className="card media-upload" aria-label={t('media.upload_title')}>
        <h2 className="t-heading" style={{ marginTop: 0 }}>
          {t('media.upload_title')}
        </h2>
        <p className="t-meta">{t('media.max_size_hint')}</p>
        {(clientError || serverError) && (
          <Alert kind="error" title={clientError || serverError} />
        )}
        <form onSubmit={onUpload} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="media-file">
              {t('media.file')}
            </label>
            <input
              ref={fileInputRef}
              id="media-file"
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,video/mp4,.jpg,.jpeg,.png,.mp4"
              onChange={onFileChange}
            />
            <div className="media-upload__file-row">
              <Button
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadMutation.isPending}
              >
                {t('media.choose_file')}
              </Button>
              <span className="t-meta media-upload__file-name">
                {file ? file.name : t('media.no_file')}
              </span>
            </div>
          </div>
          <div className="form-row">
            <SelectField
              id="media-day"
              label={t('media.day')}
              value={dayId}
              onChange={(e) => onDayChange(e.target.value)}
            >
              <option value="">{t('media.no_day')}</option>
              {days.map((day, index) => (
                <option key={day.id} value={day.id}>
                  {t('days.day_n', { n: index + 1 })} · {formatDateLong(day.date)}
                  {day.title ? ` · ${day.title}` : ''}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="media-goal"
              label={t('media.goal')}
              value={goalId}
              disabled={!dayId}
              onChange={(e) => setGoalId(e.target.value)}
            >
              <option value="">{t('media.no_goal')}</option>
              {goalsForDay.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </SelectField>
          </div>
          {uploadMutation.isPending && (
            <div
              className="progress media-upload__progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-label={t('media.uploading', { percent })}
            >
              <div className="progress__bar" style={{ width: `${percent}%` }} />
            </div>
          )}
          <Button type="submit" loading={uploadMutation.isPending}>
            {uploadMutation.isPending
              ? t('media.uploading', { percent })
              : t('media.upload')}
          </Button>
        </form>
      </section>

      {mediaQuery.isPending && (
        <div className="stack" role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 140 }} />
          <Skeleton style={{ height: 140 }} />
        </div>
      )}

      {mediaQuery.isError && (
        <Alert
          kind="error"
          title={t('media.load_failed')}
          action={
            <Button variant="secondary" onClick={() => mediaQuery.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(mediaQuery.error).detail}
        </Alert>
      )}

      {mediaQuery.isSuccess && totalItems === 0 && (
        <div className="card empty-state">
          <h2 className="t-heading" style={{ margin: 0 }}>
            {t('media.empty_title')}
          </h2>
          <p className="t-body" style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            {t('media.empty_hint')}
          </p>
          <Button onClick={() => fileInputRef.current?.click()}>{t('media.upload_cta')}</Button>
        </div>
      )}

      {mediaQuery.isSuccess && totalItems > 0 && (
        <div className="media-groups">
          {groups.map((group) => {
            const dayIndex = days.findIndex((day) => day.id === group.day_id)
            const dayTitle =
              group.title ||
              (dayIndex !== -1 ? t('days.day_n', { n: dayIndex + 1 }) : '')
            const heading = group.date
              ? t('media.group_date', {
                  date: formatDateLong(group.date),
                  title: dayTitle,
                })
              : t('media.group_no_day')
            return (
              <section key={group.day_id ?? 'no-day'} className="media-group">
                <h3 className="t-heading media-group__title">{heading}</h3>
                <div className="media-grid">
                  {(group.items ?? []).map((item) => {
                    const original = mediaUrl(item.original_path)
                    const thumb = mediaUrl(item.thumb_path) || original
                    return (
                      <figure key={item.id} className="card media-item">
                        {item.kind === 'video' ? (
                          <video
                            className="media-item__media"
                            controls
                            preload="metadata"
                            src={original}
                            poster={thumb || undefined}
                          />
                        ) : (
                          <a href={original} target="_blank" rel="noreferrer">
                            <img
                              className="media-item__media"
                              src={thumb}
                              alt={t('media.photo')}
                              loading="lazy"
                            />
                          </a>
                        )}
                        <figcaption className="media-item__caption">
                          <span className="t-meta">
                            {item.kind === 'video' ? t('media.video') : t('media.photo')}
                            {item.size_bytes ? ` · ${formatBytes(item.size_bytes)}` : ''}
                          </span>
                          <Button
                            variant="danger-ghost"
                            className="btn--small"
                            onClick={() => setDeleteTarget(item)}
                          >
                            {t('media.delete')}
                          </Button>
                        </figcaption>
                      </figure>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('media.delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('media.delete_confirm_text')}
      </ConfirmDialog>
    </div>
  )
}
