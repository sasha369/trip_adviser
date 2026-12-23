import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Button } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { Modal } from '../../components/ui/Modal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { TextField } from '../../components/ui/TextField'
import { TextAreaField } from '../../components/ui/TextAreaField'
import { SelectField } from '../../components/ui/SelectField'
import { Alert } from '../../components/ui/Alert'
import { Icon } from '../../components/ui/Icon'
import { tripsApi } from '../../api/tripsApi'
import { extractError } from '../../api/client'
import { dayjs, formatDateLong, weekdayName } from '../../utils/date'

function DayEditModal({ open, onClose, tripId, day }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ title: '', description: '', geo_location: '' })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open || !day) return
    setForm({
      title: day.title ?? '',
      description: day.description ?? '',
      geo_location: day.geo_location ?? '',
    })
    setFields({})
    setDetail(null)
  }, [open, day])

  const mutation = useMutation({
    mutationFn: (payload) => tripsApi.updateDay(tripId, day.id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', tripId] })
      toast.success(t('days.day_updated'))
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
    try {
      await mutation.mutateAsync({
        title: form.title.trim(),
        description: form.description.trim(),
        geo_location: form.geo_location.trim(),
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('days.edit_day')}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="day-edit-form" loading={mutation.isPending}>
            {t('days.save_day')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="day-edit-form" onSubmit={onSubmit} noValidate>
        <TextField
          id="day-title"
          label={t('days.day_title')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          error={fields.title}
        />
        <TextAreaField
          id="day-description"
          label={t('days.day_description')}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          error={fields.description}
        />
        <TextField
          id="day-geo"
          label={t('days.geo_location')}
          placeholder={t('days.geo_location_ph')}
          value={form.geo_location}
          onChange={(e) => setForm({ ...form, geo_location: e.target.value })}
          error={fields.geo_location}
        />
      </form>
    </Modal>
  )
}

function GoalFormModal({ open, onClose, tripId, day, goal = null, initial = null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(goal?.id)
  const [form, setForm] = useState({
    title: '',
    description: '',
    is_mandatory: false,
    start_time: '',
    end_time: '',
  })
  const [fields, setFields] = useState({})
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    if (!open || !day) return
    const source = goal ?? initial ?? {}
    setForm({
      title: source.title ?? '',
      description: source.description ?? '',
      is_mandatory: Boolean(source.is_mandatory),
      start_time: source.start_time ?? '',
      end_time: source.end_time ?? '',
    })
    setFields({})
    setDetail(null)
  }, [open, day, goal, initial])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit ? tripsApi.updateGoal(goal.id, payload) : tripsApi.createGoal(tripId, day.id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', tripId] })
      toast.success(isEdit ? t('days.goal_updated') : t('days.goal_created'))
      onClose?.()
    },
    onError: (error) => {
      const normalized = extractError(error)
      setDetail(normalized.detail)
      setFields(normalized.fields)
    },
  })

  const validate = () => {
    const next = {}
    if (!form.title.trim()) next.title = t('days.goal_title_required')
    if (form.end_time && !form.start_time) next.end_time = t('days.goal_end_requires_start')
    else if (form.start_time && form.end_time && form.end_time <= form.start_time) {
      next.end_time = t('days.goal_end_after_start')
    }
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
      await mutation.mutateAsync({
        title: form.title.trim(),
        description: form.description.trim(),
        is_mandatory: form.is_mandatory,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
      })
    } catch {
      // ошибка уже показана в onError
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('days.edit_goal') : t('days.add_goal')}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="goal-form" loading={mutation.isPending}>
            {isEdit ? t('days.goal_save') : t('days.goal_submit')}
          </Button>
        </div>
      }
    >
      {detail && <Alert kind="error" title={detail} />}
      <form id="goal-form" onSubmit={onSubmit} noValidate>
        <TextField
          id="goal-title"
          label={t('days.goal_title')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          error={fields.title}
        />
        <TextAreaField
          id="goal-description"
          label={t('days.goal_description')}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          error={fields.description}
        />
        <div className="form-row">
          <TextField
            id="goal-start"
            type="time"
            label={t('days.goal_start')}
            value={form.start_time}
            onChange={(e) => setForm({ ...form, start_time: e.target.value })}
            error={fields.start_time}
          />
          <TextField
            id="goal-end"
            type="time"
            label={t('days.goal_end')}
            value={form.end_time}
            onChange={(e) => setForm({ ...form, end_time: e.target.value })}
            error={fields.end_time}
          />
        </div>
        <label className="check-item">
          <input
            type="checkbox"
            checked={form.is_mandatory}
            onChange={(e) => setForm({ ...form, is_mandatory: e.target.checked })}
          />
          <span>{t('days.goal_mandatory')}</span>
        </label>
      </form>
    </Modal>
  )
}

function GoalRow({
  goal,
  day,
  dayIndex,
  days,
  onToggleCompleted,
  onMove,
  onEdit,
  onDelete,
}) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `goal:${goal.id}`,
    data: { goalId: goal.id, dayId: day.id },
  })

  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined
  const timeLabel = goal.start_time
    ? goal.end_time
      ? t('days.goal_time', { start: goal.start_time.slice(0, 5), end: goal.end_time.slice(0, 5) })
      : goal.start_time.slice(0, 5)
    : null

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        'goal',
        goal.is_completed && 'goal--done',
        goal.is_mandatory && 'goal--mandatory',
        isDragging && 'goal--dragging',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid="goal-row"
    >
      <button
        type="button"
        className="goal__handle"
        aria-label={t('days.drag_aria', { title: goal.title })}
        {...attributes}
        {...listeners}
      >
        <Icon name="grip" size={16} />
      </button>
      <label className="goal__check">
        <input
          type="checkbox"
          checked={Boolean(goal.is_completed)}
          aria-label={`${t('days.completed_label')}: ${goal.title}`}
          onChange={(e) => onToggleCompleted(goal, e.target.checked)}
        />
      </label>
      <div className="goal__body">
        <div className="goal__title-row">
          {timeLabel && <span className="goal__time t-meta">{timeLabel}</span>}
          <span className="goal__title t-label">{goal.title}</span>
          {goal.is_mandatory && (
            <Chip kind="active">{t('days.mandatory')}</Chip>
          )}
        </div>
        {goal.description && <p className="goal__desc t-meta">{goal.description}</p>}
      </div>
      <div className="goal__controls">
        <SelectField
          id={`move-goal-${goal.id}`}
          label={t('days.move_to')}
          className="field--compact goal__move"
          aria-label={`${t('days.move_to')}: ${goal.title}`}
          value={day.id}
          onChange={(e) => {
            if (e.target.value !== day.id) onMove(goal, e.target.value)
          }}
        >
          {days.map((item, index) => (
            <option key={item.id} value={item.id}>
              {t('days.day_n', { n: index + 1 })}
            </option>
          ))}
        </SelectField>
        <div className="goal__actions">
          <Button variant="ghost" className="btn--small" onClick={() => onEdit(day, goal)}>
            {t('common.edit')}
          </Button>
          <Button variant="danger-ghost" className="btn--small" onClick={() => onDelete(goal)}>
            {t('days.goal_delete')}
          </Button>
        </div>
      </div>
      <span className="sr-only">{t('days.day_n', { n: dayIndex + 1 })}</span>
    </li>
  )
}

function DayCard({
  day,
  dayIndex,
  days,
  tripId,
  onEditDay,
  onAddGoal,
  onEditGoal,
  onDeleteGoal,
  onToggleCompleted,
  onMoveGoal,
}) {
  const { t } = useTranslation()
  const { setNodeRef, isOver } = useDroppable({
    id: `day:${day.id}`,
    data: { dayId: day.id },
  })
  const goals = [...(day.goals ?? [])].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)),
  )

  return (
    <section
      ref={setNodeRef}
      className={['card day', isOver && 'day--over'].filter(Boolean).join(' ')}
      aria-label={t('days.day_n', { n: dayIndex + 1 })}
    >
      <header className="day__head">
        <div>
          <p className="t-meta day__date">
            {t('days.day_n', { n: dayIndex + 1 })} · {formatDateLong(day.date)} ·{' '}
            {weekdayName(day.date, true)}
          </p>
          {day.title && <h3 className="t-heading day__title">{day.title}</h3>}
          {day.description && <p className="t-body day__desc">{day.description}</p>}
          {day.geo_location && (
            <p className="t-meta day__geo">
              <Icon name="mapPin" size={14} />
              <span>{day.geo_location}</span>
            </p>
          )}
        </div>
        <Button variant="ghost" className="btn--small" onClick={() => onEditDay(day)}>
          {t('days.edit_day')}
        </Button>
      </header>

      {goals.length === 0 ? (
        <p className="day__empty t-meta">{t('days.goals_empty')}</p>
      ) : (
        <ul className="goals">
          {goals.map((goal) => (
            <GoalRow
              key={goal.id}
              goal={goal}
              day={day}
              dayIndex={dayIndex}
              days={days}
              onToggleCompleted={onToggleCompleted}
              onMove={onMoveGoal}
              onEdit={onEditGoal}
              onDelete={onDeleteGoal}
            />
          ))}
        </ul>
      )}

      {isOver && <p className="day__drop-hint t-label">{t('days.drop_hint')}</p>}
      <div className="day__actions">
        <Button variant="secondary" className="btn--small" onClick={() => onAddGoal(day)}>
          {t('days.add_goal')}
        </Button>
      </div>
      <span className="sr-only">{tripId}</span>
    </section>
  )
}

function CalendarView({ days, month, onPrev, onNext, tripId }) {
  const { t } = useTranslation()
  const byDate = useMemo(() => {
    const map = {}
    for (const day of days) map[day.date] = day
    return map
  }, [days])
  const totalGoals = days.reduce((sum, day) => sum + (day.goals?.length ?? 0), 0)

  const monthStart = month.startOf('month')
  const offset = (monthStart.day() + 6) % 7
  const gridStart = monthStart.subtract(offset, 'day')
  const cells = Array.from({ length: 42 }, (_, i) => gridStart.add(i, 'day'))
  const weekdays = t('days.weekdays').split(',')

  return (
    <div className="calendar" data-trip={tripId}>
      <div className="calendar__head">
        <Button
          variant="secondary"
          className="btn--icon btn--small"
          onClick={onPrev}
          aria-label={t('days.calendar_prev')}
        >
          <Icon name="chevronLeft" size={16} />
        </Button>
        <h2 className="t-heading calendar__month">{month.format('MMMM YYYY')}</h2>
        <Button
          variant="secondary"
          className="btn--icon btn--small"
          onClick={onNext}
          aria-label={t('days.calendar_next')}
        >
          <Icon name="chevronRight" size={16} />
        </Button>
      </div>
      {totalGoals === 0 && <p className="t-meta calendar__empty">{t('days.calendar_empty')}</p>}
      <div className="calendar__weekdays" aria-hidden="true">
        {weekdays.map((name) => (
          <span key={name} className="t-meta calendar__weekday">
            {name.trim()}
          </span>
        ))}
      </div>
      <div className="calendar__grid" role="grid" aria-label={month.format('MMMM YYYY')}>
        {cells.map((cell) => {
          const dateStr = cell.format('YYYY-MM-DD')
          const day = byDate[dateStr]
          const dayIndex = day ? days.findIndex((item) => item.id === day.id) : -1
          const inMonth = cell.month() === month.month()
          const goals = day
            ? [...(day.goals ?? [])].sort(
                (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
              )
            : []
          return (
            <div
              key={dateStr}
              role="gridcell"
              className={[
                'calendar__cell',
                !inMonth && 'calendar__cell--outside',
                day && 'calendar__cell--trip',
              ]
                .filter(Boolean)
                .join(' ')}
              data-date={dateStr}
            >
              <span className="t-meta calendar__day-num">{cell.format('D')}</span>
              {day && (
                <div className="calendar__day">
                  <p className="t-label calendar__day-title">
                    {t('days.day_n', { n: dayIndex + 1 })}
                    {day.title ? ` · ${day.title}` : ''}
                  </p>
                  {goals.length > 0 && (
                    <p className="t-meta">{t('days.calendar_goals_count', { count: goals.length })}</p>
                  )}
                  <ul className="calendar__goals">
                    {goals.map((goal) => (
                      <li
                        key={goal.id}
                        className={['calendar__goal', goal.is_completed && 'calendar__goal--done']
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {goal.start_time ? `${goal.start_time.slice(0, 5)} ` : ''}
                        {goal.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function DaysTab({ trip }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [view, setView] = useState('list')
  const [month, setMonth] = useState(() => dayjs(trip.start_date).startOf('month'))
  const [editDay, setEditDay] = useState(null)
  const [goalModal, setGoalModal] = useState(null)
  const [deleteGoalTarget, setDeleteGoalTarget] = useState(null)
  const [activeGoal, setActiveGoal] = useState(null)

  useEffect(() => {
    setMonth(dayjs(trip.start_date).startOf('month'))
  }, [trip.id, trip.start_date])

  const days = useMemo(
    () => [...(trip.days ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date))),
    [trip.days],
  )

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  )

  const toggleCompletedMutation = useMutation({
    mutationFn: ({ goalId, is_completed }) => tripsApi.updateGoal(goalId, { is_completed }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id] })
      toast.success(t('days.goal_completed'))
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const moveMutation = useMutation({
    mutationFn: ({ goalId, dayId }) => tripsApi.updateGoal(goalId, { day_id: dayId }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id] })
      const index = days.findIndex((item) => item.id === vars.dayId)
      if (index !== -1) {
        toast.success(t('days.goal_moved', { day: index + 1 }))
      }
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const deleteGoalMutation = useMutation({
    mutationFn: (goalId) => tripsApi.deleteGoal(goalId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', trip.id] })
      toast.success(t('days.goal_deleted'))
      setDeleteGoalTarget(null)
    },
    onError: (error) => toast.error(extractError(error).detail),
  })

  const onMoveGoal = (goal, dayId) => {
    if (!dayId || goal.day_id === dayId) return
    moveMutation.mutate({ goalId: goal.id, dayId })
  }

  const onDragStart = (event) => {
    const goalId = event.active?.data?.current?.goalId
    for (const day of days) {
      const found = (day.goals ?? []).find((goal) => goal.id === goalId)
      if (found) {
        setActiveGoal(found)
        return
      }
    }
  }

  const onDragEnd = (event) => {
    setActiveGoal(null)
    const goalId = event.active?.data?.current?.goalId
    const targetDayId = event.over?.data?.current?.dayId
    if (!goalId || !targetDayId) return
    for (const day of days) {
      const goal = (day.goals ?? []).find((item) => item.id === goalId)
      if (goal) {
        if (goal.day_id !== targetDayId) onMoveGoal(goal, targetDayId)
        return
      }
    }
  }

  if (days.length === 0) {
    return <Alert kind="info" title={t('days.no_days')} />
  }

  return (
    <div className="days-tab">
      <div className="tabs days-tab__switch" role="tablist" aria-label={t('trip.tabs_days')}>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'list'}
          className={`tab ${view === 'list' ? 'tab--active' : ''}`}
          onClick={() => setView('list')}
        >
          {t('days.view_list')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'calendar'}
          className={`tab ${view === 'calendar' ? 'tab--active' : ''}`}
          onClick={() => setView('calendar')}
        >
          {t('days.view_calendar')}
        </button>
      </div>

      {view === 'calendar' ? (
        <CalendarView
          days={days}
          month={month}
          tripId={trip.id}
          onPrev={() => setMonth((value) => value.subtract(1, 'month'))}
          onNext={() => setMonth((value) => value.add(1, 'month'))}
        />
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setActiveGoal(null)}
        >
          <div className="days-grid">
            {days.map((day, index) => (
              <DayCard
                key={day.id}
                day={day}
                dayIndex={index}
                days={days}
                tripId={trip.id}
                onEditDay={setEditDay}
                onAddGoal={(targetDay) => setGoalModal({ day: targetDay, goal: null })}
                onEditGoal={(targetDay, goal) => setGoalModal({ day: targetDay, goal })}
                onDeleteGoal={setDeleteGoalTarget}
                onToggleCompleted={(goal, is_completed) =>
                  toggleCompletedMutation.mutate({ goalId: goal.id, is_completed })
                }
                onMoveGoal={onMoveGoal}
              />
            ))}
          </div>
          <DragOverlay>
            {activeGoal ? (
              <div className="goal goal--overlay">
                <span className="goal__title t-label">{activeGoal.title}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <DayEditModal
        open={Boolean(editDay)}
        onClose={() => setEditDay(null)}
        tripId={trip.id}
        day={editDay}
      />

      <GoalFormModal
        open={Boolean(goalModal)}
        onClose={() => setGoalModal(null)}
        tripId={trip.id}
        day={goalModal?.day ?? null}
        goal={goalModal?.goal ?? null}
      />

      <ConfirmDialog
        open={Boolean(deleteGoalTarget)}
        title={t('days.goal_delete_confirm_title')}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleteGoalTarget(null)}
        onConfirm={() => deleteGoalMutation.mutate(deleteGoalTarget.id)}
        loading={deleteGoalMutation.isPending}
      >
        {t('days.goal_delete_confirm_text', { title: deleteGoalTarget?.title ?? '' })}
      </ConfirmDialog>
    </div>
  )
}
