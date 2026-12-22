import { useTranslation } from 'react-i18next'
import { Modal } from './Modal'
import { Button } from './Button'

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  loading = false,
  danger = true,
}) {
  const { t } = useTranslation()
  return (
    <Modal
      open={open}
      title={title ?? t('common.delete_confirm_title')}
      onClose={onCancel}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </div>
      }
    >
      <p className="t-body" style={{ margin: 0, color: 'var(--color-text-muted)' }}>
        {children ?? t('common.delete_confirm_text')}
      </p>
    </Modal>
  )
}
