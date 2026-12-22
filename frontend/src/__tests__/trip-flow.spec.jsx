import { describe, expect, it } from 'vitest'
import { fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addTrip, db, findUserByEmail } from '../mocks/db'
import { demoSession, renderApp, screen } from '../test/renderApp'

function seedTrip({ start = '2027-07-10', end = '2027-07-12', title = 'Поездка' } = {}) {
  const user = findUserByEmail('demo@trip.pl')
  const trip = addTrip({
    user_id: user.id,
    title,
    start_date: start,
    end_date: end,
    origin: 'Москва',
    destination: 'Сочи',
  })
  trip.days = ['2027-07-10', '2027-07-11', '2027-07-12'].map((date) => ({
    id: crypto.randomUUID(),
    date,
    title: '',
    description: '',
    geo_location: '',
    goals: [],
  }))
  return trip
}

describe('S3/S4 · поездка, дни, цели, перенос и календарь', () => {
  it('создаёт поездку, добавляет цель, переносит её в другой день и показывает в календаре', async () => {
    const user = userEvent.setup()
    renderApp('/', { auth: demoSession() })

    await user.click(await screen.findByRole('button', { name: 'Создать путешествие' }))
    const createDialog = await screen.findByRole('dialog')
    fireEvent.change(within(createDialog).getByLabelText('Название'), {
      target: { value: 'Море в июле' },
    })
    fireEvent.change(within(createDialog).getByLabelText('Дата начала'), {
      target: { value: '2027-07-10' },
    })
    fireEvent.change(within(createDialog).getByLabelText('Дата окончания'), {
      target: { value: '2027-07-12' },
    })
    fireEvent.change(within(createDialog).getByLabelText('Точка старта'), {
      target: { value: 'Москва' },
    })
    fireEvent.change(within(createDialog).getByLabelText('Точка назначения'), {
      target: { value: 'Сочи' },
    })
    await user.click(within(createDialog).getByRole('button', { name: 'Создать путешествие' }))

    await screen.findByRole('heading', { name: 'Море в июле' }, { timeout: 3000 })
    await screen.findByRole('tab', { name: 'Дни' }, { timeout: 3000 })
    const addGoalButtons = await screen.findAllByRole('button', { name: 'Добавить цель' })
    expect(addGoalButtons.length).toBe(3)
    await user.click(addGoalButtons[0])

    const goalDialog = await screen.findByRole('dialog')
    fireEvent.change(within(goalDialog).getByLabelText('Название цели'), {
      target: { value: 'Музей' },
    })
    fireEvent.change(within(goalDialog).getByLabelText('Время начала'), {
      target: { value: '10:00' },
    })
    fireEvent.change(within(goalDialog).getByLabelText('Время окончания'), {
      target: { value: '12:00' },
    })
    await user.click(within(goalDialog).getByLabelText('Обязательная'))
    await user.click(within(goalDialog).getByRole('button', { name: 'Добавить цель' }))

    const goalRow = await screen.findByTestId('goal-row', {}, { timeout: 3000 })
    expect(within(goalRow).getByText('Музей')).toBeVisible()
    expect(within(goalRow).getByText('10:00–12:00')).toBeVisible()
    expect(within(goalRow).getByText('Обязательно')).toBeVisible()

    const moveSelect = within(goalRow).getByRole('combobox')
    const dayOptions = within(moveSelect).getAllByRole('option')
    await user.selectOptions(moveSelect, dayOptions[1].value)

    await waitFor(
      () => {
        const day2 = screen.getByRole('region', { name: 'День 2' })
        expect(within(day2).getByText('Музей')).toBeInTheDocument()
        const day1 = screen.getByRole('region', { name: 'День 1' })
        expect(within(day1).queryByText('Музей')).toBeNull()
      },
      { timeout: 3000 },
    )

    await user.click(screen.getByRole('tab', { name: 'Календарь' }))
    const grid = await screen.findByRole('grid')
    const cell = grid.querySelector('[data-date="2027-07-11"]')
    expect(cell).not.toBeNull()
    expect(within(cell).getByText(/Музей/)).toBeInTheDocument()
  })
})

describe('S5 · билеты, стыковки и OCR-автозаполнение', () => {
  it('добавляет билет, ловит короткую стыковку и подтверждает распознанный билет', async () => {
    const user = userEvent.setup()
    const trip = seedTrip()
    renderApp(`/trips/${trip.id}/tickets`, { auth: demoSession() })

    const addButtons = await screen.findAllByRole(
      'button',
      { name: 'Добавить билет' },
      { timeout: 3000 },
    )
    await user.click(addButtons[0])
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Отправление'), {
      target: { value: '2027-07-10T10:00' },
    })
    fireEvent.change(within(dialog).getByLabelText('Прибытие'), {
      target: { value: '2027-07-10T14:00' },
    })
    fireEvent.change(within(dialog).getByLabelText('Пункт отправления'), {
      target: { value: 'Москва' },
    })
    fireEvent.change(within(dialog).getByLabelText('Пункт прибытия'), {
      target: { value: 'Сочи' },
    })
    fireEvent.change(within(dialog).getByLabelText('Номер рейса / поезда'), {
      target: { value: '777А' },
    })
    fireEvent.change(within(dialog).getByLabelText('Место / вагон'), {
      target: { value: '12' },
    })
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить билет' }))

    await screen.findByText('777А', {}, { timeout: 3000 })
    expect(screen.getAllByText('Москва → Сочи').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Добавить билет' }))
    dialog = await screen.findByRole('dialog')
    await user.selectOptions(
      within(dialog).getByLabelText('Цепочка'),
      within(dialog).getByRole('option', { name: 'В существующую цепочку 1' }),
    )
    fireEvent.change(within(dialog).getByLabelText('Отправление'), {
      target: { value: '2027-07-10T14:10' },
    })
    fireEvent.change(within(dialog).getByLabelText('Прибытие'), {
      target: { value: '2027-07-10T16:00' },
    })
    fireEvent.change(within(dialog).getByLabelText('Пункт отправления'), {
      target: { value: 'Сочи' },
    })
    fireEvent.change(within(dialog).getByLabelText('Пункт прибытия'), {
      target: { value: 'Адлер' },
    })
    fireEvent.change(within(dialog).getByLabelText('Номер рейса / поезда'), {
      target: { value: '013Б' },
    })
    fireEvent.change(within(dialog).getByLabelText('Место / вагон'), {
      target: { value: '5' },
    })
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить билет' }))

    await screen.findByText('Проблема со стыковкой', {}, { timeout: 3000 })
    expect(screen.getAllByText(/Минимум 30 минут/).length).toBeGreaterThan(0)
    await user.click(within(dialog).getByRole('button', { name: 'Отмена' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const ocrText = [
      'Поезд 012А',
      'Пункт отправления: Москва',
      'Пункт назначения: Санкт-Петербург',
      '12.07.2027 15:10',
      '12.07.2027 18:30',
      'Место: 12',
    ].join('\n')
    fireEvent.change(screen.getByLabelText('Текст билета'), { target: { value: ocrText } })
    await user.click(screen.getByRole('button', { name: 'Распознать' }))

    await screen.findByText('Проверьте распознанные данные', {}, { timeout: 5000 })
    const draft = screen.getByText('Проверьте распознанные данные').closest('.draft')
    expect(within(draft).getByText('012А')).toBeVisible()
    expect(within(draft).getByText('Поезд')).toBeVisible()
    await user.click(within(draft).getByRole('button', { name: 'Подтвердить' }))

    await waitFor(
      () => {
        expect(screen.queryByText('Проверьте распознанные данные')).toBeNull()
        expect(screen.getByText('012А')).toBeInTheDocument()
      },
      { timeout: 3000 },
    )
    expect(screen.getAllByText('Москва → Санкт-Петербург').length).toBeGreaterThan(0)
  })
})

describe('S6/S7/S8 · вещи, медиа, профиль и путники', () => {
  it('применяет шаблон вещей, отмечает взятое и добавляет вещь', async () => {
    const user = userEvent.setup()
    const trip = seedTrip()
    renderApp(`/trips/${trip.id}/packing`, { auth: demoSession() })

    await screen.findByText('Список вещей пуст', {}, { timeout: 3000 })
    await screen.findByRole('option', { name: 'Базовый набор' }, { timeout: 3000 })
    const templateSelect = screen.getByLabelText('Применить шаблон')
    await user.selectOptions(
      templateSelect,
      within(templateSelect).getByRole('option', { name: 'Базовый набор' }),
    )
    await user.click(screen.getByRole('button', { name: 'Применить шаблон' }))

    await screen.findByText('Паспорт', {}, { timeout: 3000 })
    expect(screen.getByText('Зарядка')).toBeVisible()
    expect(screen.getByText('Футболка')).toBeVisible()
    expect(screen.getByText('Не забудьте важные вещи')).toBeVisible()

    await user.click(screen.getByLabelText('Взято: Паспорт'))
    await screen.findByText('Собрано 1 из 3', {}, { timeout: 3000 })
    expect(screen.getByText(/Ещё не отмечены как взятые: Зарядка/)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Добавить' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Название вещи'), {
      target: { value: 'Зонт' },
    })
    await user.click(within(dialog).getByRole('button', { name: 'Добавить' }))

    await screen.findByText('Зонт', {}, { timeout: 3000 })
  })

  it('загружает фото в медиа-архив', async () => {
    const user = userEvent.setup()
    const trip = seedTrip()
    renderApp(`/trips/${trip.id}/media`, { auth: demoSession() })

    await screen.findByText('Добавьте фото и впечатления о поездке', {}, { timeout: 3000 })
    const file = new File(['fake-png-bytes'], 'photo.png', { type: 'image/png' })
    const input = screen.getByLabelText('Файл')
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByText('photo.png')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Загрузить' }))

    await screen.findByRole('heading', { name: 'Без дня' }, { timeout: 3000 })
    await screen.findByText(/^Фото/, {}, { timeout: 3000 })
  })

  it('профиль: сохраняет уведомления, добавляет путника и шаблон', async () => {
    const user = userEvent.setup()
    renderApp('/profile', { auth: demoSession() })

    await screen.findByRole('heading', { name: 'Профиль и уведомления' }, { timeout: 3000 })

    await user.click(screen.getByRole('button', { name: 'Добавить путника' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Имя'), { target: { value: 'Анна' } })
    fireEvent.change(within(dialog).getByLabelText('Фамилия'), { target: { value: 'Иванова' } })
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))
    await screen.findByText('Анна Иванова', {}, { timeout: 3000 })

    const emailBox = await screen.findByLabelText('Email-уведомления')
    await user.click(emailBox)
    await user.click(screen.getByRole('button', { name: 'Сохранить настройки' }))
    await waitFor(
      () => expect(db.preferences.some((item) => item.email_enabled)).toBe(true),
      { timeout: 3000 },
    )

    await user.click(screen.getByRole('button', { name: 'Создать шаблон' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Название шаблона'), {
      target: { value: 'Мой набор' },
    })
    fireEvent.change(within(dialog).getByLabelText('Название'), {
      target: { value: 'Крем от солнца' },
    })
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }))

    await screen.findByText('Мой набор', {}, { timeout: 3000 })
    expect(screen.getByText(/Крем от солнца/)).toBeVisible()
  })
})
