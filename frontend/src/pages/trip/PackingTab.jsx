import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Alert'
import { Chip } from '../../components/ui/Chip'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { TextField } from '../../components/ui/TextField'
import { SelectField } from '../../components/ui/SelectField'
import { Skeleton } from '../../components/ui/Skeleton'
import { packingApi } from '../../api/packingApi'
import { extractError } from '../../api/client'
import {
  DEFAULT_CATEGORY,
  PACKING_CATEGORIES,
  categoryKey,
  categoryOrder,
  normalizeCategory,
} from '../../utils/packing'

function PackingItemModal({ open, onClose, tripId, item = null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(item?.id)
  const [form, setForm] = useState({
    name: '',
    category: DEFAULT_CATEGORY,
    is_important: false,
    is_packed: false,
  })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open) return
    setFields({})
    setDetail(null)
    if (item) {
      setForm({
        name: item.name ?? '',
        category: normalizeCategory(item.category),
        is_important: Boolean(item.is_important),
        is_packed: Boolean(item.is_packed),
      })
    } else {
      setForm({ name: '', category: DEFAULT_CATEGORY, is_important: false, is_packed: false })
    }
  }, [open, item])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit ? packingApi.updateItem(item.id, payload) : packingApi.createItem(tripId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', tripId, 'packing'] })
      toast.success(isEdit ? t('packing.updated') : t('packing.added'))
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
    if (!form.name.trim()) {
      setFields({ name: t('packing.name_required') })
      return
    }
    setFields({})
    try {
      await mutation.mutateAsync({
        name: form.name.trim(),
        category: normalizeCategory(form.category),
        is_important: form.is_important,
        is_packed: form.is_packed,
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('packing.edit') : t('packing.add_title')}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('packing.cancel')}
          </Button>
          <Button type="submit" form="packing-item-form" loading={mutation.isPending}>
            {isEdit ? t('packing.save') : t('packing.add')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="packing-item-form" onSubmit={onSubmit} noValidate>
        <TextField
          id="packing-name"
          label={t('packing.name')}
          placeholder={t('packing.name_ph')}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          error={fields.name}
        />
        <SelectField
          id="packing-category"
          label={t('packing.category')}
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          error={fields.category}
        >
          {PACKING_CATEGORIES.map((category) => (
            <option key={category.value} value={category.value}>
              {t(category.key)}
            </option>
          ))}
        </SelectField>
        <div className="check-list">
          <label className="check-item">
            <input
              type="checkbox"
              checked={form.is_important}
              onChange={(e) => setForm({ ...form, is_important: e.target.checked })}
            />
            <span>{t('packing.important')}</span>
          </label>
          <label className="check-item">
            <input
              type="checkbox"
              checked={form.is_packed}
              onChange={(e) => setForm({ ...form, is_packed: e.target.checked })}
            />
            <span>{t('packing.packed')}</span>
          </label>
        </div>
      </form>
    </Modal>
  )
}

export function PackingTab({ trip }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [itemModal, setItemModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [templateId, setTemplateId] = useState('')

  const itemsQuery = useQuery({
    queryKey: ['trip', trip.id, 'packing'],
    queryFn: () => packingApi.listItems(trip.id),
  })
  const templatesQuery = useQuery({
    queryKey: ['packing-templates'],
    queryFn: () => packingApi.listTemplates(),
  })

  const items = itemsQuery.data ?? []
  const total = items.length
  const packed = items.filter((item) => item.is_packed).length
  const percent = total ? Math.round((packed * 100) / total) : 0

  const grouped = useMemo(() => {
    return PACKING_CATEGORIES.map((category) => ({
      ...category,
      items: items
        .filter((item) => normalizeCategory(item.category) === category.value)
        .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    })).sort((a, b) => categoryOrder(a.value) - categoryOrder(b.value))
  }, [items])

  const importantItems = items.filter((item) => item.is_important)
  const unpackedImportant = importantItems.filter((item) => !item.is_packed)
  const showImportantState = trip.effective_status !== 'completed'

  const updateMutation = useMutation({
    mutationFn: ({ itemId, payload }) => packingApi.updateItem(itemId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'packing'] })
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const deleteMutation = useMutation({
    mutationFn: (itemId) => packingApi.deleteItem(itemId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'packing'] })
      toast.success(t('packing.deleted'))
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const applyTemplateMutation = useMutation({
    mutationFn: async (template) => {
      const templateItems = template.items ?? []
      await Promise.all(
        templateItems.map((item) =>
          packingApi.createItem(trip.id, {
            name: item.name,
            category: normalizeCategory(item.category),
            is_important: Boolean(item.is_important),
            is_packed: false,
          }),
        ),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id, 'packing'] })
      toast.success(t('packing.template_applied'))
      setTemplateId('')
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const onApplyTemplate = async () => {
    const template = (templatesQuery.data ?? []).find((item) => item.id === templateId)
    if (!template) return
    try {
      await applyTemplateMutation.mutateAsync(template)
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <div className="packing-tab">
      <div className="section-head">
        <div>
          <h2 className="t-heading" style={{ margin: 0 }}>
            {t('packing.title')}
          </h2>
          {total > 0 && (
            <p className="t-meta" style={{ margin: '4px 0 0' }}>
              {t('packing.progress', { packed, total })}
            </p>
          )}
        </div>
        <Button onClick={() => setItemModal({ item: null })}>{t('packing.add')}</Button>
      </div>

      {total > 0 && (
        <div
          className="progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={packed}
          aria-label={t('packing.progress', { packed, total })}
        >
          <div className="progress__bar" style={{ width: `${percent}%` }} />
        </div>
      )}

      <div className="packing-toolbar card">
        <SelectField
          id="packing-template"
          label={t('packing.template_apply')}
          className="field--compact"
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
        >
          <option value="">{t('packing.template_placeholder')}</option>
          {(templatesQuery.data ?? []).map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </SelectField>
        <Button
          variant="secondary"
          onClick={onApplyTemplate}
          disabled={!templateId}
          loading={applyTemplateMutation.isPending}
        >
          {t('packing.template_apply')}
        </Button>
      </div>

      {showImportantState && unpackedImportant.length > 0 && (
        <Alert kind="warning" title={t('packing.important_alert_title')}>
          {t('packing.important_alert_text', {
            names: unpackedImportant.map((item) => item.name).join(', '),
          })}
        </Alert>
      )}
      {showImportantState && importantItems.length > 0 && unpackedImportant.length === 0 && (
        <Alert kind="success" title={t('packing.all_packed')} />
      )}

      {itemsQuery.isPending && (
        <div className="stack" role="status" aria-label={t('common.loading')}>
          <Skeleton style={{ height: 48 }} />
          <Skeleton style={{ height: 48 }} />
          <Skeleton style={{ height: 48 }} />
        </div>
      )}

      {itemsQuery.isError && (
        <Alert
          kind="error"
          title={t('common.load_failed')}
          action={
            <Button variant="secondary" onClick={() => itemsQuery.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {extractError(itemsQuery.error).detail}
        </Alert>
      )}

      {itemsQuery.isSuccess && total === 0 && (
        <div className="card empty-state">
          <h3 className="t-heading" style={{ margin: 0 }}>
            {t('packing.empty_title')}
          </h3>
          <p className="t-body" style={{ margin: 0, color: 'var(--color-text-muted)' }}>
            {t('packing.empty_hint')}
          </p>
          <Button onClick={() => setItemModal({ item: null })}>{t('packing.add')}</Button>
        </div>
      )}

      {itemsQuery.isSuccess && total > 0 && (
        <div className="packing-groups">
          {grouped
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <section key={group.value} className="card packing-group">
                <header className="packing-group__head">
                  <h3 className="t-heading" style={{ margin: 0 }}>
                    {t(categoryKey(group.value))}
                  </h3>
                  <span className="t-meta">
                    {group.items.filter((item) => item.is_packed).length} / {group.items.length}
                  </span>
                </header>
                <ul className="packing-list">
                  {group.items.map((item) => {
                    const importantUnpacked = item.is_important && !item.is_packed
                    return (
                      <li
                        key={item.id}
                        className={[
                          'packing-item',
                          item.is_packed && 'packing-item--packed',
                          importantUnpacked && 'packing-item--important',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <label className="check-item packing-item__check">
                          <input
                            type="checkbox"
                            checked={Boolean(item.is_packed)}
                            aria-label={`${t('packing.packed')}: ${item.name}`}
                            onChange={(e) =>
                              updateMutation.mutate({
                                itemId: item.id,
                                payload: { is_packed: e.target.checked },
                              })
                            }
                          />
                          <span className="packing-item__name t-label">{item.name}</span>
                        </label>
                        {item.is_important && (
                          <Chip kind="active" icon="!">
                            {t('packing.important_flag')}
                          </Chip>
                        )}
                        {importantUnpacked && (
                          <span className="t-meta packing-item__warn">
                            {t('packing.unpacked_important')}
                          </span>
                        )}
                        <label className="check-item packing-item__important">
                          <input
                            type="checkbox"
                            checked={Boolean(item.is_important)}
                            aria-label={`${t('packing.important')}: ${item.name}`}
                            onChange={(e) =>
                              updateMutation.mutate({
                                itemId: item.id,
                                payload: { is_important: e.target.checked },
                              })
                            }
                          />
                          <span>{t('packing.important')}</span>
                        </label>
                        <div className="packing-item__actions">
                          <Button
                            variant="ghost"
                            className="btn--small"
                            onClick={() => setItemModal({ item })}
                          >
                            {t('packing.edit')}
                          </Button>
                          <Button
                            variant="danger-ghost"
                            className="btn--small"
                            onClick={() => setDeleteTarget(item)}
                          >
                            {t('packing.delete')}
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
        </div>
      )}

      <PackingItemModal
        open={Boolean(itemModal)}
        onClose={() => setItemModal(null)}
        tripId={trip.id}
        item={itemModal?.item ?? null}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('packing.delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      >
        {t('packing.delete_confirm_text', { name: deleteTarget?.name ?? '' })}
      </ConfirmDialog>
    </div>
  )
}
