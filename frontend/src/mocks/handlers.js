import { delay, http, HttpResponse } from 'msw'
import {
  createResetToken,
  createUser,
  consumeResetToken,
  DAY_MS,
  db,
  findUserByEmail,
  issueSession,
  publicUser,
  rotateSession,
  uuid,
  userIdFromAccess,
} from './db'

/**
 * MSW-обработчики: 1:1 по фактическим маршрутам backend.
 * Формат ошибок — {code, detail, fields}; валидация — 400, доменные ошибки — 422.
 */

const LATENCY = () => delay(150 + Math.random() * 200)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_CONNECTION_MS = 30 * 60 * 1000
const MAX_MEDIA_SIZE = 50 * 1024 * 1024
const MAX_EXTRACT_SIZE = 10 * 1024 * 1024
const PACKING_CATEGORIES = ['одежда', 'техника', 'документы', 'еда', 'другое']
const TICKET_STATUS_TRANSITIONS = {
  required: ['booked', 'purchased'],
  booked: ['purchased', 'required'],
  purchased: ['booked'],
}
const TICKET_TRANSPORTS = ['plane', 'bus', 'train', 'car']
const TICKET_REQUIRED = [
  'transport_type',
  'departure_at',
  'arrival_at',
  'origin_point',
  'destination_point',
  'route_number',
  'seat',
]
const MEDIA_EXT_KIND = { '.jpg': 'photo', '.jpeg': 'photo', '.png': 'photo', '.mp4': 'video' }
const MEDIA_MIME_KIND = { 'image/jpeg': 'photo', 'image/png': 'photo', 'video/mp4': 'video' }

const json = (body, status = 200, init) => HttpResponse.json(body, { status, ...init })
const noContent = () => new HttpResponse(null, { status: 204 })
const validationError = (detail, fields) => json({ code: 'validation_error', detail, fields }, 400)
const domainError = (code, detail, fields = {}) => json({ code, detail, fields }, 422)
const notFound = () => json({ code: 'not_found', detail: 'Не найдено', fields: {} }, 404)

function unauthorized() {
  return json({ code: 'unauthorized', detail: 'Требуется аутентификация', fields: {} }, 401)
}

function forbidden(detail) {
  return json({ code: 'permission_denied', detail, fields: {} }, 403)
}

function bearer(request) {
  const header = request.headers.get('Authorization') ?? ''
  return header.startsWith('Bearer ') ? header.slice(7) : null
}

function authUser(request) {
  const userId = userIdFromAccess(bearer(request))
  if (!userId) return null
  return db.users.find((u) => u.id === userId) ?? null
}

function bodyOf(request) {
  return request.json().catch(() => ({}))
}

function todayDate() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function eachDate(start, end) {
  const out = []
  let current = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  while (current <= last) {
    out.push(current.toISOString().slice(0, 10))
    current = new Date(current.getTime() + DAY_MS)
  }
  return out
}

function effectiveStatus(trip) {
  if (trip.status_manual) return trip.status
  const today = todayDate()
  if (today < trip.start_date) return 'planned'
  if (today > trip.end_date) return 'completed'
  return 'active'
}

function tripPublic(trip) {
  return {
    id: trip.id,
    title: trip.title,
    start_date: trip.start_date,
    end_date: trip.end_date,
    origin: trip.origin,
    destination: trip.destination,
    travelers: [...(trip.travelers ?? [])],
    status: trip.status,
    status_manual: Boolean(trip.status_manual),
    effective_status: effectiveStatus(trip),
  }
}

function sortGoals(goals) {
  return [...(goals ?? [])].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)),
  )
}

function goalPublic(dayId, goal) {
  return {
    id: goal.id,
    day_id: dayId,
    title: goal.title,
    description: goal.description ?? '',
    is_mandatory: Boolean(goal.is_mandatory),
    start_time: goal.start_time ?? null,
    end_time: goal.end_time ?? null,
    is_completed: Boolean(goal.is_completed),
    sort_order: goal.sort_order ?? 0,
  }
}

function dayPublic(day) {
  return {
    id: day.id,
    date: day.date,
    title: day.title ?? '',
    description: day.description ?? '',
    geo_location: day.geo_location ?? '',
    goals: sortGoals(day.goals).map((goal) => goalPublic(day.id, goal)),
  }
}

function tripDetail(trip) {
  return {
    ...tripPublic(trip),
    days: [...(trip.days ?? [])]
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map(dayPublic),
  }
}

function ownedTrip(request, tripId) {
  const user = authUser(request)
  if (!user) return null
  return db.trips.find((trip) => trip.id === tripId && trip.user_id === user.id) ?? null
}

function findDayInTrip(trip, dayId) {
  return (trip.days ?? []).find((day) => day.id === dayId) ?? null
}

function reindexGoals(day) {
  sortGoals(day.goals).forEach((goal, index) => {
    goal.sort_order = index * 10
  })
}

function validateGoalInterval(data, existing = {}) {
  const start = data.start_time !== undefined ? data.start_time : existing.start_time
  const end = data.end_time !== undefined ? data.end_time : existing.end_time
  if (end && !start) return { end_time: ['Интервал требует времени начала'] }
  if (start && end && String(end) <= String(start)) {
    return { end_time: ['Время окончания должно быть позже начала'] }
  }
  return null
}

// ---------- tickets helpers ----------

function parseDateValue(value) {
  if (!value) return null
  const raw = String(value)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) {
    return new Date(`${raw}:00.000Z`)
  }
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function groupOfTicket(ticket) {
  return db.ticketGroups.find((group) => group.id === ticket.group_id)
}

function ticketPublic(ticket) {
  return {
    id: ticket.id,
    group: ticket.group_id,
    transport_type: ticket.transport_type,
    departure_at: ticket.departure_at,
    arrival_at: ticket.arrival_at,
    origin_point: ticket.origin_point,
    destination_point: ticket.destination_point,
    route_number: ticket.route_number,
    seat: ticket.seat,
    travelers: [...(ticket.travelers ?? [])],
    order: ticket.order ?? 0,
    status: ticket.status,
    ticket_file_link: ticket.ticket_file_link ?? null,
  }
}

function nextTicketOrder(groupId) {
  const last = db.tickets
    .filter((ticket) => ticket.group_id === groupId)
    .sort((a, b) => (b.order ?? 0) - (a.order ?? 0))[0]
  return last ? last.order + 10 : 0
}

function chainTickets(groupId) {
  return db.tickets
    .filter((ticket) => ticket.group_id === groupId)
    .sort(
      (a, b) =>
        (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)),
    )
}

function reindexTickets(groupId) {
  chainTickets(groupId).forEach((ticket, index) => {
    ticket.order = index * 10
  })
}

function chainViolation(groupId) {
  const chain = chainTickets(groupId)
  for (let i = 0; i < chain.length - 1; i += 1) {
    const prev = chain[i]
    const next = chain[i + 1]
    const gapMs = parseDateValue(next.departure_at) - parseDateValue(prev.arrival_at)
    if (gapMs < MIN_CONNECTION_MS) {
      const minutes = Math.floor(gapMs / 60000)
      return domainError('connection_gap', `Стыковка ${minutes} мин < 30 мин`, {
        order: ['connection_gap'],
        departure_at: ['connection_gap'],
      })
    }
  }
  return null
}

function validateTicketFields(data, trip, existing = null) {
  const fields = {}
  const merged = {
    transport_type: data.transport_type ?? existing?.transport_type,
    departure_at: data.departure_at !== undefined ? data.departure_at : existing?.departure_at,
    arrival_at: data.arrival_at !== undefined ? data.arrival_at : existing?.arrival_at,
    origin_point: data.origin_point ?? existing?.origin_point,
    destination_point: data.destination_point ?? existing?.destination_point,
    route_number: data.route_number ?? existing?.route_number,
    seat: data.seat ?? existing?.seat,
  }
  if (!merged.transport_type || !TICKET_TRANSPORTS.includes(merged.transport_type)) {
    fields.transport_type = ['Недопустимый тип транспорта']
  }
  for (const key of ['origin_point', 'destination_point', 'route_number', 'seat']) {
    if (!String(merged[key] ?? '').trim()) fields[key] = ['Обязательное поле.']
  }
  const departure = parseDateValue(merged.departure_at)
  const arrival = parseDateValue(merged.arrival_at)
  if (!departure) fields.departure_at = ['Обязательное поле.']
  if (!arrival) fields.arrival_at = ['Обязательное поле.']
  if (departure && arrival && departure >= arrival) {
    fields.departure_at = ['Дата вылета должна быть раньше даты прилета']
  }
  if (Object.keys(fields).length) {
    return { error: validationError('Проверьте поля формы', fields) }
  }
  if (data.status !== undefined && !['required', 'booked', 'purchased'].includes(data.status)) {
    return { error: domainError('invalid_status', `Неизвестный статус: ${data.status}`, { status: ['invalid'] }) }
  }
  const dateStr = departure.toISOString().slice(0, 10)
  if (dateStr < trip.start_date || dateStr > trip.end_date) {
    return {
      error: domainError('ticket_dates_outside', 'Даты билета вне дат путешествия', {
        departure_at: ['outside_trip_dates'],
      }),
    }
  }
  return {
    merged: {
      ...merged,
      departure_at: departure.toISOString(),
      arrival_at: arrival.toISOString(),
    },
  }
}

// ---------- OCR mock ----------

const OCR_TRANSPORT_WORDS = [
  ['самолет', 'plane'],
  ['авиа', 'plane'],
  ['поезд', 'train'],
  ['электрич', 'train'],
  ['автобус', 'bus'],
  ['маршрут', 'bus'],
  ['автомобиль', 'car'],
  ['такси', 'car'],
]

function cleanPoint(value) {
  if (!value) return null
  const cleaned = value.trim().replace(/^[ .,;]+|[ .,;]+$/g, '')
  if (!cleaned) return null
  if (/^\d{1,2}:\d{2}$/.test(cleaned) || /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(cleaned)) return null
  return cleaned.slice(0, 200)
}

function parseTicketTextMock(text) {
  const source = String(text ?? '')
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const flat = lines.join(' ')
  const lower = flat.toLowerCase()
  const result = {}

  for (const [word, kind] of OCR_TRANSPORT_WORDS) {
    if (lower.includes(word)) {
      result.transport_type = kind
      break
    }
  }

  const routeMatch = flat.match(
    /(?:рейс|поезд|автобус|электричка|маршрутка)\s*[№#]?\s*([A-Za-zА-Яа-яЁё]{0,3}\s?\d{1,5}[A-Za-zА-Яа-яЁё]?)/i,
  )
  if (routeMatch) result.route_number = routeMatch[1].split(/\s+/).join(' ')

  const seatMatch = flat.match(/(?:место|seat)\s*[:№]?\s*([0-9]{1,4}[A-Za-zА-Яа-яЁё]?)/i)
  if (seatMatch) result.seat = seatMatch[1]

  for (const line of lines) {
    if (!result.origin_point) {
      const match = line.match(/(?:пункт отправления|откуда|отправление|from)\s*[:-]\s*(.+)/i)
      if (match) {
        const point = cleanPoint(match[1])
        if (point) result.origin_point = point
      }
    }
    if (!result.destination_point) {
      const match = line.match(
        /(?:пункт назначения|куда|прибытие|назначение|to)\s*[:-]\s*(.+)/i,
      )
      if (match) {
        const point = cleanPoint(match[1])
        if (point) result.destination_point = point
      }
    }
  }

  if (!result.origin_point || !result.destination_point) {
    const arrow = flat.match(
      /([A-Za-zА-Яа-яЁё .-]{2,100})\s*(?:→|->|—>)\s*([A-Za-zА-Яа-яЁё .-]{2,100})/u,
    )
    if (arrow) {
      const origin = cleanPoint(arrow[1])
      const destination = cleanPoint(arrow[2])
      if (origin && !result.origin_point) result.origin_point = origin
      if (destination && !result.destination_point) result.destination_point = destination
    }
  }

  const parseDate = (value) => {
    const parts = value.split(/[./]/).map((part) => Number(part))
    if (parts.length !== 3 || parts.some((part) => Number.isNaN(part))) return null
    let [day, month, year] = parts
    if (year < 100) year += 2000
    const date = new Date(Date.UTC(year, month - 1, day))
    return Number.isNaN(date.getTime()) ? null : date
  }
  const parseTime = (value) => {
    const [h, m] = value.split(':').map((part) => Number(part))
    if (h > 23 || m > 59) return null
    return { h, m }
  }
  const combine = (day, time) => {
    if (!day || !time) return null
    return new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), time.h, time.m),
    ).toISOString()
  }

  const dates = (flat.match(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g) ?? [])
    .map(parseDate)
    .filter(Boolean)
  const times = (flat.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g) ?? [])
    .map(parseTime)
    .filter(Boolean)

  if (dates.length && times.length) {
    const departure = combine(dates[0], times[0])
    if (departure) result.departure_at = departure
    const arrivalDate = dates[1] ?? dates[0]
    const arrivalTime = times[1] ?? null
    if (arrivalTime) {
      const arrival = combine(arrivalDate, arrivalTime)
      if (arrival) result.arrival_at = arrival
    }
  }

  result.warnings = TICKET_REQUIRED.filter((field) => !result[field]).map(
    (field) => `Не распознано поле: ${field}`,
  )
  return result
}

// ---------- media helpers ----------

/**
 * Разбор multipart-формы. В jsdom глобальный File отличается от File из undici,
 * поэтому request.formData() падает на встроенном парсере — разбираем тело сами.
 */
async function parseFormData(request) {
  const contentType = request.headers.get('content-type') ?? ''
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType)
  if (!contentType.includes('multipart/form-data') || !boundaryMatch) {
    return request.formData().catch(() => null)
  }
  const boundary = `--${boundaryMatch[1] || boundaryMatch[2]}`
  let raw = ''
  try {
    raw = await request.text()
  } catch {
    return null
  }
  const form = new FormData()
  for (const chunk of raw.split(boundary).slice(1, -1)) {
    const part = chunk.replace(/^\r?\n/, '')
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd === -1) continue
    const rawHeaders = part.slice(0, headerEnd)
    const body = part.slice(headerEnd + 4).replace(/\r?\n$/, '')
    const nameMatch = /name="([^"]*)"/i.exec(rawHeaders)
    if (!nameMatch) continue
    const filenameMatch = /filename="([^"]*)"/i.exec(rawHeaders)
    if (filenameMatch) {
      const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(rawHeaders)
      const file = new File([body], filenameMatch[1], {
        type: typeMatch ? typeMatch[1].trim() : '',
      })
      form.append(nameMatch[1], file)
    } else {
      form.append(nameMatch[1], body)
    }
  }
  return form
}

function mediaKindFromFile(file) {
  const name = String(file.name ?? '')
  const dot = name.lastIndexOf('.')
  const ext = dot === -1 ? '' : name.slice(dot).toLowerCase()
  const extKind = MEDIA_EXT_KIND[ext]
  if (!extKind) return null
  const mime = String(file.type ?? '').toLowerCase()
  const mimeKind = MEDIA_MIME_KIND[mime]
  if (mimeKind && mimeKind !== extKind) return null
  return extKind
}

function mediaPublic(item) {
  const trip = db.trips.find((t) => t.id === item.trip_id)
  const day = trip?.days?.find((d) => d.id === item.day_id) ?? null
  return {
    id: item.id,
    trip: item.trip_id,
    day: item.day_id ?? null,
    day_date: day?.date ?? null,
    goal: item.goal_id ?? null,
    kind: item.kind,
    original_path: item.original_path,
    thumb_path: item.thumb_path ?? null,
    size_bytes: item.size_bytes ?? 0,
  }
}

// ---------- packing helpers ----------

function packingItemPublic(item) {
  return {
    id: item.id,
    trip: item.trip_id,
    name: item.name,
    category: item.category,
    is_important: Boolean(item.is_important),
    is_packed: Boolean(item.is_packed),
  }
}

function packingTemplatePublic(template) {
  return {
    id: template.id,
    user: template.user_id ?? null,
    name: template.name,
    items: (template.items ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      is_important: Boolean(item.is_important),
    })),
  }
}

function validateTemplatePayload(body) {
  const fields = {}
  if (!String(body.name ?? '').trim()) fields.name = ['Обязательное поле.']
  if (!Array.isArray(body.items)) {
    fields.items = ['Обязательное поле.']
  } else {
    body.items.forEach((item, index) => {
      if (!String(item?.name ?? '').trim()) {
        fields[`items`] = fields[`items`] ?? []
        fields[`items`].push(`items.${index}.name: Обязательное поле.`)
      }
      if (item?.category && !PACKING_CATEGORIES.includes(item.category)) {
        fields[`items`] = fields[`items`] ?? []
        fields[`items`].push(`items.${index}.category: Недопустимое значение.`)
      }
    })
  }
  return Object.keys(fields).length ? fields : null
}

export const handlers = [
  // --- accounts ---
  http.post('*/api/auth/register', async ({ request }) => {
    await LATENCY()
    const body = await bodyOf(request)
    const fields = {}
    if (!body.name?.trim()) fields.name = 'Укажите имя'
    if (!EMAIL_RE.test(String(body.email ?? ''))) fields.email = 'Некорректный email'
    if (!body.password || String(body.password).length < 8) fields.password = 'Минимум 8 символов'
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (findUserByEmail(body.email)) {
      return validationError('Проверьте поля формы', { email: 'Этот email уже зарегистрирован' })
    }
    const user = createUser(body)
    const session = issueSession(user.id)
    return json({ access: session.access, refresh: session.refresh, user: publicUser(user) }, 201)
  }),

  http.post('*/api/auth/login', async ({ request }) => {
    await LATENCY()
    const { email, password } = await bodyOf(request)
    const user = findUserByEmail(email)
    if (!user || user.password !== password) {
      return json({ code: 'invalid_credentials', detail: 'Неверный email или пароль', fields: {} }, 400)
    }
    const session = issueSession(user.id)
    return json({ access: session.access, refresh: session.refresh, user: publicUser(user) })
  }),

  http.post('*/api/auth/refresh', async ({ request }) => {
    await LATENCY()
    const { refresh } = await bodyOf(request)
    const access = rotateSession(refresh)
    if (!access) {
      return json({ code: 'invalid_refresh', detail: 'Сессия истекла', fields: {} }, 401)
    }
    return json({ access })
  }),

  http.post('*/api/auth/reset', async ({ request }) => {
    await LATENCY()
    const { email } = await bodyOf(request)
    const user = findUserByEmail(email)
    if (!user) {
      return json(
        { code: 'email_not_found', detail: 'Пользователь с таким email не найден', fields: {} },
        400,
      )
    }
    const token = createResetToken(user.id)
    return json({
      detail: `Если email существует, письмо со ссылкой отправлено (Мок: код для confirm — ${token})`,
    })
  }),

  http.post('*/api/auth/reset/confirm', async ({ request }) => {
    await LATENCY()
    const { token, password } = await bodyOf(request)
    const userId = consumeResetToken(token)
    if (!userId) {
      return json({ code: 'invalid_token', detail: 'Ссылка устарела или неверна', fields: {} }, 400)
    }
    const user = db.users.find((u) => u.id === userId)
    if (user) user.password = password
    return json({ detail: 'Пароль изменён' })
  }),

  http.get('*/api/profile', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    return json(publicUser(user))
  }),

  http.patch('*/api/profile', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    const fields = {}
    if (body.name !== undefined && !String(body.name).trim()) fields.name = ['Обязательное поле.']
    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase()
      if (!EMAIL_RE.test(email)) fields.email = ['Некорректный email']
      else {
        const other = findUserByEmail(email)
        if (other && other.id !== user.id) fields.email = ['Этот email уже зарегистрирован']
      }
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (body.name !== undefined) user.name = String(body.name).trim()
    if (body.email !== undefined) user.email = String(body.email).trim().toLowerCase()
    return json(publicUser(user))
  }),

  // --- travelers ---
  http.get('*/api/travelers', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    return json(
      db.travelers
        .filter((traveler) => traveler.user_id === user.id)
        .sort((a, b) =>
          `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`),
        )
        .map(({ id, first_name, last_name, birth_date }) => ({
          id,
          first_name,
          last_name,
          birth_date: birth_date ?? null,
        })),
    )
  }),

  http.post('*/api/travelers', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    const fields = {}
    if (!String(body.first_name ?? '').trim()) fields.first_name = ['Обязательное поле.']
    if (!String(body.last_name ?? '').trim()) fields.last_name = ['Обязательное поле.']
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const traveler = {
      id: uuid(),
      user_id: user.id,
      first_name: String(body.first_name).trim(),
      last_name: String(body.last_name).trim(),
      birth_date: body.birth_date || null,
    }
    db.travelers.push(traveler)
    return json(
      {
        id: traveler.id,
        first_name: traveler.first_name,
        last_name: traveler.last_name,
        birth_date: traveler.birth_date,
      },
      201,
    )
  }),

  http.patch('*/api/travelers/:travelerId', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const traveler = db.travelers.find(
      (item) => item.id === params.travelerId && item.user_id === user.id,
    )
    if (!traveler) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    if (body.first_name !== undefined && !String(body.first_name).trim()) {
      fields.first_name = ['Обязательное поле.']
    }
    if (body.last_name !== undefined && !String(body.last_name).trim()) {
      fields.last_name = ['Обязательное поле.']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (body.first_name !== undefined) traveler.first_name = String(body.first_name).trim()
    if (body.last_name !== undefined) traveler.last_name = String(body.last_name).trim()
    if (body.birth_date !== undefined) traveler.birth_date = body.birth_date || null
    return json({
      id: traveler.id,
      first_name: traveler.first_name,
      last_name: traveler.last_name,
      birth_date: traveler.birth_date,
    })
  }),

  http.delete('*/api/travelers/:travelerId', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const index = db.travelers.findIndex(
      (item) => item.id === params.travelerId && item.user_id === user.id,
    )
    if (index === -1) return notFound()
    db.travelers.splice(index, 1)
    for (const trip of db.trips) {
      if (trip.user_id === user.id) {
        trip.travelers = (trip.travelers ?? []).filter((id) => id !== params.travelerId)
      }
    }
    for (const ticket of db.tickets) {
      ticket.travelers = (ticket.travelers ?? []).filter((id) => id !== params.travelerId)
    }
    return noContent()
  }),

  // --- notifications ---
  http.get('*/api/notifications/preferences', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    let pref = db.preferences.find((item) => item.user_id === user.id)
    if (!pref) {
      pref = {
        id: uuid(),
        user_id: user.id,
        email_enabled: false,
        push_enabled: true,
        reminder_offset_seconds: 86400,
      }
      db.preferences.push(pref)
    }
    return json({
      id: pref.id,
      email_enabled: pref.email_enabled,
      push_enabled: pref.push_enabled,
      reminder_offset_seconds: pref.reminder_offset_seconds,
    })
  }),

  http.put('*/api/notifications/preferences', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    let pref = db.preferences.find((item) => item.user_id === user.id)
    if (!pref) {
      pref = {
        id: uuid(),
        user_id: user.id,
        email_enabled: false,
        push_enabled: true,
        reminder_offset_seconds: 86400,
      }
      db.preferences.push(pref)
    }
    const fields = {}
    if (
      body.reminder_offset_seconds !== undefined &&
      (!Number.isInteger(Number(body.reminder_offset_seconds)) ||
        Number(body.reminder_offset_seconds) < 1)
    ) {
      fields.reminder_offset_seconds = ['Ensure this value is greater than or equal to 1.']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (body.email_enabled !== undefined) pref.email_enabled = Boolean(body.email_enabled)
    if (body.push_enabled !== undefined) pref.push_enabled = Boolean(body.push_enabled)
    if (body.reminder_offset_seconds !== undefined) {
      pref.reminder_offset_seconds = Number(body.reminder_offset_seconds)
    }
    return json({
      id: pref.id,
      email_enabled: pref.email_enabled,
      push_enabled: pref.push_enabled,
      reminder_offset_seconds: pref.reminder_offset_seconds,
    })
  }),

  http.get('*/api/notifications/log', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    return json(
      db.notificationLogs
        .filter((item) => item.user_id === user.id)
        .map((item) => ({
          id: item.id,
          trip: item.trip_id ?? null,
          title: item.title,
          message: item.message ?? '',
          channel: item.channel,
          type: item.type,
          sent_at: item.sent_at ?? null,
        })),
    )
  }),

  http.get('*/api/push/public-key', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    return json({
      public_key:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    })
  }),

  http.post('*/api/push/subscribe', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    const fields = {}
    if (!body.endpoint || !/^https?:\/\//.test(String(body.endpoint))) {
      fields.endpoint = ['Введите корректный URL.']
    }
    if (!body.keys?.p256dh) fields.keys = { p256dh: ['Обязательное поле.'] }
    if (!body.keys?.auth) {
      fields.keys = { ...(fields.keys ?? {}), auth: ['Обязательное поле.'] }
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const existing = db.pushSubscriptions.find((item) => item.endpoint === body.endpoint)
    if (existing) {
      existing.user_id = user.id
      existing.keys = body.keys
      existing.browser = body.browser ?? existing.browser
      existing.user_agent = body.user_agent ?? existing.user_agent
    } else {
      db.pushSubscriptions.push({
        id: uuid(),
        user_id: user.id,
        endpoint: body.endpoint,
        keys: body.keys,
        browser: body.browser ?? 'unknown',
        user_agent: body.user_agent ?? '',
      })
    }
    return json({ detail: 'Подписка сохранена' }, 201)
  }),

  http.delete('*/api/push/subscribe', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    if (!body.endpoint) {
      return validationError('Проверьте поля формы', { endpoint: ['Обязательное поле.'] })
    }
    db.pushSubscriptions = db.pushSubscriptions.filter(
      (item) => !(item.user_id === user.id && item.endpoint === body.endpoint),
    )
    return noContent()
  }),

  // --- trips ---
  http.get('*/api/trips/', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const url = new URL(request.url)
    const statusParam = url.searchParams.get('status')
    let trips = db.trips.filter((trip) => trip.user_id === user.id)
    if (['planned', 'active', 'completed'].includes(statusParam)) {
      trips = trips.filter((trip) => effectiveStatus(trip) === statusParam)
    }
    return json(trips.map(tripPublic))
  }),

  http.post('*/api/trips/', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    const fields = {}
    for (const key of ['title', 'origin', 'destination']) {
      if (!String(body[key] ?? '').trim()) fields[key] = ['Обязательное поле.']
    }
    if (!body.start_date) fields.start_date = ['Обязательное поле.']
    if (!body.end_date) fields.end_date = ['Обязательное поле.']
    if (body.start_date && body.end_date && body.end_date < body.start_date) {
      fields.end_date = ['Дата окончания раньше даты начала']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const travelers = Array.isArray(body.travelers)
      ? body.travelers.filter((id) =>
          db.travelers.some((traveler) => traveler.id === id && traveler.user_id === user.id),
        )
      : []
    const trip = {
      id: uuid(),
      user_id: user.id,
      title: String(body.title).trim(),
      start_date: body.start_date,
      end_date: body.end_date,
      origin: String(body.origin).trim(),
      destination: String(body.destination).trim(),
      travelers,
      status: 'planned',
      status_manual: false,
      days: eachDate(body.start_date, body.end_date).map((date) => ({
        id: uuid(),
        date,
        title: '',
        description: '',
        geo_location: '',
        goals: [],
      })),
    }
    db.trips.push(trip)
    return json(tripPublic(trip), 201)
  }),

  http.post('*/api/trips/:tripId/copy/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    if (!body.start_date) fields.start_date = ['Обязательное поле.']
    if (!body.end_date) fields.end_date = ['Обязательное поле.']
    if (body.start_date && body.end_date && body.end_date < body.start_date) {
      fields.end_date = ['Дата окончания раньше даты начала']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const oldDays = [...(trip.days ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date)))
    const newTrip = {
      id: uuid(),
      user_id: trip.user_id,
      title: trip.title,
      start_date: body.start_date,
      end_date: body.end_date,
      origin: trip.origin,
      destination: trip.destination,
      travelers: [...(trip.travelers ?? [])],
      status: 'planned',
      status_manual: false,
      days: eachDate(body.start_date, body.end_date).map((date, index) => {
        const oldDay = oldDays[index]
        return {
          id: uuid(),
          date,
          title: oldDay?.title ?? '',
          description: oldDay?.description ?? '',
          geo_location: oldDay?.geo_location ?? '',
          goals: (oldDay?.goals ?? []).map((goal) => ({
            id: uuid(),
            title: goal.title,
            description: goal.description ?? '',
            is_mandatory: Boolean(goal.is_mandatory),
            start_time: goal.start_time ?? null,
            end_time: goal.end_time ?? null,
            is_completed: false,
            sort_order: goal.sort_order ?? 0,
          })),
        }
      }),
    }
    db.trips.push(newTrip)
    return json(tripPublic(newTrip), 201)
  }),

  http.get('*/api/trips/:tripId/route-options/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const q = (value) => encodeURIComponent(value).replace(/%20/g, '+')
    const o = q(trip.origin)
    const d = q(trip.destination)
    const mapUrl = `https://yandex.ru/maps/?rtext=${o}~${d}&rtt=auto`
    return json({
      map_url: mapUrl,
      options: [
        { transport: 'plane', search_url: `https://www.aviasales.ru/?from=${o}&to=${d}` },
        { transport: 'train', search_url: `https://www.tutu.ru/poezda/?from=${o}&to=${d}` },
        { transport: 'bus', search_url: `https://www.tutu.ru/bus/?from=${o}&to=${d}` },
        { transport: 'car', search_url: mapUrl },
      ],
    })
  }),

  http.patch('*/api/trips/:tripId/days/:dayId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const day = findDayInTrip(trip, params.dayId)
    if (!day) return notFound()
    const body = await bodyOf(request)
    if (body.title !== undefined) day.title = String(body.title).slice(0, 200)
    if (body.description !== undefined) day.description = String(body.description).slice(0, 2000)
    if (body.geo_location !== undefined) day.geo_location = String(body.geo_location).slice(0, 200)
    return json(dayPublic(day))
  }),

  http.get('*/api/trips/:tripId/days/:dayId/goals/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const day = findDayInTrip(trip, params.dayId)
    if (!day) return notFound()
    return json(sortGoals(day.goals).map((goal) => goalPublic(day.id, goal)))
  }),

  http.post('*/api/trips/:tripId/days/:dayId/goals/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const day = findDayInTrip(trip, params.dayId)
    if (!day) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    if (!String(body.title ?? '').trim()) fields.title = ['Обязательное поле.']
    const interval = validateGoalInterval(body)
    if (interval) Object.assign(fields, interval)
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const last = sortGoals(day.goals).at(-1)
    const goal = {
      id: uuid(),
      title: String(body.title).trim(),
      description: String(body.description ?? ''),
      is_mandatory: Boolean(body.is_mandatory),
      start_time: body.start_time || null,
      end_time: body.end_time || null,
      is_completed: false,
      sort_order:
        body.sort_order !== undefined ? Number(body.sort_order) : last ? last.sort_order + 10 : 0,
    }
    day.goals.push(goal)
    return json(goalPublic(day.id, goal), 201)
  }),

  http.patch('*/api/goals/:goalId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    let oldDay = null
    let goal = null
    let trip = null
    for (const candidateTrip of db.trips.filter((item) => item.user_id === user.id)) {
      for (const day of candidateTrip.days ?? []) {
        const found = (day.goals ?? []).find((item) => item.id === params.goalId)
        if (found) {
          oldDay = day
          goal = found
          trip = candidateTrip
          break
        }
      }
      if (goal) break
    }
    if (!goal) return notFound()
    const fields = {}
    if (body.title !== undefined && !String(body.title).trim()) {
      fields.title = ['Обязательное поле.']
    }
    const interval = validateGoalInterval(body, goal)
    if (interval) Object.assign(fields, interval)
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)

    let targetDay = oldDay
    if (body.day_id !== undefined && body.day_id !== oldDay.id) {
      let foundAnywhere = null
      for (const candidateTrip of db.trips) {
        for (const day of candidateTrip.days ?? []) {
          if (day.id === body.day_id) foundAnywhere = { day, trip: candidateTrip }
        }
      }
      if (!foundAnywhere) {
        return validationError('Проверьте поля формы', { day_id: ['Invalid pk'] })
      }
      if (foundAnywhere.trip.id !== trip.id) {
        return domainError('cross_trip_move', 'Цель нельзя перенести в день другой поездки', {
          day_id: ['other_trip'],
        })
      }
      targetDay = foundAnywhere.day
    }

    if (body.title !== undefined) goal.title = String(body.title).trim()
    if (body.description !== undefined) goal.description = String(body.description)
    if (body.is_mandatory !== undefined) goal.is_mandatory = Boolean(body.is_mandatory)
    if (body.is_completed !== undefined) goal.is_completed = Boolean(body.is_completed)
    if (body.start_time !== undefined) goal.start_time = body.start_time || null
    if (body.end_time !== undefined) goal.end_time = body.end_time || null

    if (targetDay.id !== oldDay.id) {
      oldDay.goals = oldDay.goals.filter((item) => item.id !== goal.id)
      if (body.sort_order !== undefined) goal.sort_order = Number(body.sort_order)
      else {
        const last = sortGoals(targetDay.goals).at(-1)
        goal.sort_order = last ? last.sort_order + 10 : 0
      }
      targetDay.goals.push(goal)
      reindexGoals(oldDay)
      reindexGoals(targetDay)
    } else {
      if (body.sort_order !== undefined) goal.sort_order = Number(body.sort_order)
      reindexGoals(targetDay)
    }
    return json(goalPublic(targetDay.id, goal))
  }),

  http.delete('*/api/goals/:goalId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    for (const trip of db.trips.filter((item) => item.user_id === user.id)) {
      for (const day of trip.days ?? []) {
        const index = (day.goals ?? []).findIndex((goal) => goal.id === params.goalId)
        if (index !== -1) {
          day.goals.splice(index, 1)
          reindexGoals(day)
          return noContent()
        }
      }
    }
    return notFound()
  }),

  http.get('*/api/trips/:tripId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    return json(tripDetail(trip))
  }),

  http.patch('*/api/trips/:tripId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    for (const key of ['title', 'origin', 'destination']) {
      if (body[key] !== undefined && !String(body[key]).trim()) {
        fields[key] = ['Обязательное поле.']
      }
    }
    const newStart = body.start_date ?? trip.start_date
    const newEnd = body.end_date ?? trip.end_date
    if (newEnd < newStart) fields.end_date = ['Дата окончания раньше даты начала']
    if (body.status !== undefined && !['planned', 'active', 'completed'].includes(body.status)) {
      fields.status = ['Недопустимое значение.']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)

    const expected = eachDate(newStart, newEnd)
    const existing = new Map((trip.days ?? []).map((day) => [day.date, day]))
    const dropped = [...existing.values()].filter((day) => !expected.includes(day.date))
    if (dropped.some((day) => (day.goals ?? []).length > 0)) {
      return domainError(
        'dates_drop_goal',
        'В днях за пределами новых дат есть цели - перенесите или удалите их',
      )
    }
    for (const day of dropped) {
      trip.days = trip.days.filter((item) => item.id !== day.id)
    }
    for (const date of expected) {
      if (!existing.has(date)) {
        trip.days.push({
          id: uuid(),
          date,
          title: '',
          description: '',
          geo_location: '',
          goals: [],
        })
      }
    }
    if (body.title !== undefined) trip.title = String(body.title).trim()
    if (body.start_date !== undefined) trip.start_date = body.start_date
    if (body.end_date !== undefined) trip.end_date = body.end_date
    if (body.origin !== undefined) trip.origin = String(body.origin).trim()
    if (body.destination !== undefined) trip.destination = String(body.destination).trim()
    if (body.travelers !== undefined) {
      trip.travelers = (Array.isArray(body.travelers) ? body.travelers : []).filter((id) =>
        db.travelers.some((traveler) => traveler.id === id && traveler.user_id === user.id),
      )
    }
    if (body.status !== undefined) {
      trip.status = body.status
      trip.status_manual = true
    }
    return json(tripPublic(trip))
  }),

  http.delete('*/api/trips/:tripId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const tripId = trip.id
    db.trips = db.trips.filter((item) => item.id !== tripId)
    db.packingItems = db.packingItems.filter((item) => item.trip_id !== tripId)
    db.media = db.media.filter((item) => item.trip_id !== tripId)
    const groupIds = db.ticketGroups
      .filter((group) => group.trip_id === tripId)
      .map((group) => group.id)
    db.ticketGroups = db.ticketGroups.filter((group) => group.trip_id !== tripId)
    db.tickets = db.tickets.filter((ticket) => !groupIds.includes(ticket.group_id))
    return noContent()
  }),

  // --- tickets ---
  http.get('*/api/trips/:tripId/tickets/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const groupIds = db.ticketGroups
      .filter((group) => group.trip_id === trip.id)
      .map((group) => group.id)
    return json(
      db.tickets
        .filter((ticket) => groupIds.includes(ticket.group_id))
        .sort(
          (a, b) =>
            (a.order ?? 0) - (b.order ?? 0) || String(a.departure_at).localeCompare(String(b.departure_at)),
        )
        .map(ticketPublic),
    )
  }),

  http.post('*/api/trips/:tripId/tickets/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const body = await bodyOf(request)
    const validated = validateTicketFields(body, trip)
    if (validated.error) return validated.error
    if (body.status !== undefined && !['required', 'booked', 'purchased'].includes(body.status)) {
      return domainError('invalid_status', `Неизвестный статус: ${body.status}`, {
        status: ['invalid'],
      })
    }

    let group = null
    let createdGroup = false
    if (body.group) {
      group = db.ticketGroups.find(
        (item) => item.id === body.group && item.trip_id === trip.id,
      )
      if (!group) {
        return domainError(
          'group_not_found',
          'Цепочка не найдена или принадлежит другой поездке',
          { group_id: ['not_found'] },
        )
      }
    } else {
      const direction = body.direction ?? 'outbound'
      if (!['outbound', 'return', 'layover'].includes(direction)) {
        return domainError(
          'invalid_direction',
          'Направление может быть только outbound, return или layover',
        )
      }
      if (direction !== 'layover') {
        group = db.ticketGroups.find(
          (item) => item.trip_id === trip.id && item.direction === direction,
        )
      }
      if (!group) {
        group = { id: uuid(), trip_id: trip.id, direction }
        db.ticketGroups.push(group)
        createdGroup = true
      }
    }

    let travelers = []
    if (body.for_all_travelers) travelers = [...(trip.travelers ?? [])]
    else if (Array.isArray(body.travelers)) {
      travelers = body.travelers.filter((id) =>
        db.travelers.some((traveler) => traveler.id === id && traveler.user_id === user.id),
      )
    }

    const ticket = {
      id: uuid(),
      group_id: group.id,
      transport_type: validated.merged.transport_type,
      departure_at: validated.merged.departure_at,
      arrival_at: validated.merged.arrival_at,
      origin_point: validated.merged.origin_point.trim(),
      destination_point: validated.merged.destination_point.trim(),
      route_number: validated.merged.route_number.trim(),
      seat: validated.merged.seat.trim(),
      travelers,
      order: nextTicketOrder(group.id),
      status: body.status ?? 'required',
      ticket_file_link: body.ticket_file_link || null,
    }
    db.tickets.push(ticket)
    const violation = chainViolation(group.id)
    if (violation) {
      db.tickets = db.tickets.filter((item) => item.id !== ticket.id)
      if (createdGroup && chainTickets(group.id).length === 0) {
        db.ticketGroups = db.ticketGroups.filter((item) => item.id !== group.id)
      }
      return violation
    }
    return json(ticketPublic(ticket), 201)
  }),

  http.post('*/api/tickets/extract/', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    let text = ''
    let file = null
    const contentType = request.headers.get('content-type') ?? ''
    if (contentType.includes('multipart/form-data')) {
      const form = await parseFormData(request)
      if (form) {
        const fileValue = form.get('file')
        if (fileValue && typeof fileValue !== 'string') file = fileValue
        const textValue = form.get('text')
        if (typeof textValue === 'string') text = textValue.trim()
      }
    } else {
      const body = await bodyOf(request)
      text = String(body.text ?? '').trim()
    }
    if (Boolean(text) === Boolean(file)) {
      return validationError('Передайте либо text, либо file.', {
        non_field_errors: ['Передайте либо text, либо file.'],
      })
    }
    if (file) {
      if (file.size > MAX_EXTRACT_SIZE) {
        return validationError('Проверьте поля формы', { file: ['Файл больше 10 МБ.'] })
      }
      const typeOk =
        ['image/jpeg', 'image/png', 'application/pdf'].includes(String(file.type ?? '').toLowerCase()) ||
        /\.(jpe?g|png|pdf)$/i.test(file.name ?? '')
      if (!typeOk) {
        return validationError('Проверьте поля формы', {
          file: ['Поддерживаются JPEG, PNG и PDF.'],
        })
      }
    }
    const taskId = uuid()
    const record = {
      id: taskId,
      user_id: user.id,
      status: 'queued',
      result: null,
      error: '',
    }
    db.extractions.set(taskId, record)
    setTimeout(() => {
      const current = db.extractions.get(taskId)
      if (!current) return
      current.status = 'ready'
      current.result = file
        ? {
            warnings: TICKET_REQUIRED.map((field) => `Не распознано поле: ${field}`),
          }
        : parseTicketTextMock(text)
    }, 400)
    return json({ task_id: taskId, status: 'queued' }, 202)
  }),

  http.get('*/api/tickets/extract/:taskId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const record = db.extractions.get(params.taskId)
    if (!record || record.user_id !== user.id) return notFound()
    const payload = { task_id: record.id, status: record.status }
    if (record.status === 'ready') payload.result = record.result
    if (record.status === 'failed') payload.detail = record.error || 'Не удалось распознать билет'
    return json(payload)
  }),

  http.patch('*/api/tickets/:ticketId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const ticket = db.tickets.find((item) => item.id === params.ticketId)
    if (!ticket) return notFound()
    const group = groupOfTicket(ticket)
    const trip = group ? db.trips.find((item) => item.id === group.trip_id) : null
    if (!group || !trip || trip.user_id !== user.id) return notFound()
    const body = await bodyOf(request)

    const snapshotTickets = db.tickets.map((item) => ({ ...item, travelers: [...(item.travelers ?? [])] }))
    const snapshotGroups = db.ticketGroups.map((item) => ({ ...item }))

    let targetGroup = group
    if (body.group !== undefined && body.group !== group.id) {
      const found = db.ticketGroups.find(
        (item) => item.id === body.group && item.trip_id === trip.id,
      )
      if (!found) {
        return domainError(
          'group_not_found',
          'Цепочка не найдена или принадлежит другой поездке',
          { group_id: ['not_found'] },
        )
      }
      targetGroup = found
    }

    const validated = validateTicketFields(body, trip, ticket)
    if (validated.error) return validated.error

    if (body.status !== undefined && body.status !== ticket.status) {
      if (!['required', 'booked', 'purchased'].includes(body.status)) {
        return domainError('invalid_status', `Неизвестный статус: ${body.status}`, {
          status: ['invalid'],
        })
      }
      if (!(TICKET_STATUS_TRANSITIONS[ticket.status] ?? []).includes(body.status)) {
        return domainError(
          'invalid_status_transition',
          `Нельзя перейти ${ticket.status} -> ${body.status}`,
          { status: ['invalid_transition'] },
        )
      }
    }

    const moved = targetGroup.id !== group.id
    if (moved) {
      ticket.group_id = targetGroup.id
      ticket.order = body.order !== undefined ? Number(body.order) : nextTicketOrder(targetGroup.id)
    } else if (body.order !== undefined) {
      ticket.order = Number(body.order)
    }
    if (body.transport_type !== undefined) ticket.transport_type = validated.merged.transport_type
    ticket.departure_at = validated.merged.departure_at
    ticket.arrival_at = validated.merged.arrival_at
    ticket.origin_point = validated.merged.origin_point.trim()
    ticket.destination_point = validated.merged.destination_point.trim()
    ticket.route_number = validated.merged.route_number.trim()
    ticket.seat = validated.merged.seat.trim()
    if (body.ticket_file_link !== undefined) ticket.ticket_file_link = body.ticket_file_link || null
    if (Array.isArray(body.travelers)) {
      ticket.travelers = body.travelers.filter((id) =>
        db.travelers.some((traveler) => traveler.id === id && traveler.user_id === user.id),
      )
    }
    if (body.status !== undefined) ticket.status = body.status

    reindexTickets(group.id)
    if (moved) reindexTickets(targetGroup.id)

    const violation = chainViolation(group.id) ?? (moved ? chainViolation(targetGroup.id) : null)
    if (violation) {
      db.tickets = snapshotTickets
      db.ticketGroups = snapshotGroups
      return violation
    }
    const updated = db.tickets.find((item) => item.id === ticket.id)
    return json(ticketPublic(updated))
  }),

  http.delete('*/api/tickets/:ticketId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const ticket = db.tickets.find((item) => item.id === params.ticketId)
    if (!ticket) return notFound()
    const group = groupOfTicket(ticket)
    const trip = group ? db.trips.find((item) => item.id === group.trip_id) : null
    if (!group || !trip || trip.user_id !== user.id) return notFound()
    const groupId = ticket.group_id
    db.tickets = db.tickets.filter((item) => item.id !== ticket.id)
    if (chainTickets(groupId).length === 0) {
      db.ticketGroups = db.ticketGroups.filter((item) => item.id !== groupId)
    } else {
      reindexTickets(groupId)
    }
    return noContent()
  }),

  // --- packing ---
  http.get('*/api/trips/:tripId/packing', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    return json(
      db.packingItems
        .filter((item) => item.trip_id === trip.id)
        .sort(
          (a, b) =>
            String(a.name).localeCompare(String(b.name)) ||
            String(a.category).localeCompare(String(b.category)),
        )
        .map(packingItemPublic),
    )
  }),

  http.post('*/api/trips/:tripId/packing', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    if (!String(body.name ?? '').trim()) fields.name = ['Обязательное поле.']
    else if (String(body.name).length > 50) fields.name = ['Не более 50 символов.']
    const category = body.category ?? 'другое'
    if (!PACKING_CATEGORIES.includes(category)) fields.category = ['Недопустимое значение.']
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    const item = {
      id: uuid(),
      trip_id: trip.id,
      name: String(body.name).trim(),
      category,
      is_important: Boolean(body.is_important),
      is_packed: Boolean(body.is_packed),
    }
    db.packingItems.push(item)
    return json(packingItemPublic(item), 201)
  }),

  http.patch('*/api/packing/:itemId', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const item = db.packingItems.find((entry) => entry.id === params.itemId)
    if (!item) return notFound()
    const trip = db.trips.find((entry) => entry.id === item.trip_id && entry.user_id === user.id)
    if (!trip) return notFound()
    const body = await bodyOf(request)
    const fields = {}
    if (body.name !== undefined && !String(body.name).trim()) fields.name = ['Обязательное поле.']
    if (body.category !== undefined && !PACKING_CATEGORIES.includes(body.category)) {
      fields.category = ['Недопустимое значение.']
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (body.name !== undefined) item.name = String(body.name).trim()
    if (body.category !== undefined) item.category = body.category
    if (body.is_important !== undefined) item.is_important = Boolean(body.is_important)
    if (body.is_packed !== undefined) item.is_packed = Boolean(body.is_packed)
    return json(packingItemPublic(item))
  }),

  http.delete('*/api/packing/:itemId', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const item = db.packingItems.find((entry) => entry.id === params.itemId)
    if (!item) return notFound()
    const trip = db.trips.find((entry) => entry.id === item.trip_id && entry.user_id === user.id)
    if (!trip) return notFound()
    db.packingItems = db.packingItems.filter((entry) => entry.id !== item.id)
    return noContent()
  }),

  http.get('*/api/packing-templates/', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    return json(
      db.packingTemplates
        .filter((template) => template.user_id === user.id || template.user_id === null)
        .sort((a, b) => String(a.name).localeCompare(String(b.name)))
        .map(packingTemplatePublic),
    )
  }),

  http.post('*/api/packing-templates/', async ({ request }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const body = await bodyOf(request)
    const fields = validateTemplatePayload(body)
    if (fields) return validationError('Проверьте поля формы', fields)
    const template = {
      id: uuid(),
      user_id: user.id,
      name: String(body.name).trim(),
      items: body.items.map((item) => ({
        id: uuid(),
        name: String(item.name).trim(),
        category: item.category ?? 'другое',
        is_important: Boolean(item.is_important),
      })),
    }
    db.packingTemplates.push(template)
    return json(packingTemplatePublic(template), 201)
  }),

  http.get('*/api/packing-tempaltes/:templateId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const template = db.packingTemplates.find(
      (item) =>
        item.id === params.templateId && (item.user_id === user.id || item.user_id === null),
    )
    if (!template) return notFound()
    return json(packingTemplatePublic(template))
  }),

  http.patch('*/api/packing-tempaltes/:templateId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const template = db.packingTemplates.find(
      (item) =>
        item.id === params.templateId && (item.user_id === user.id || item.user_id === null),
    )
    if (!template) return notFound()
    if (template.user_id === null) return forbidden('Нельзя менять системные шаблоны')
    const body = await bodyOf(request)
    const fields = {}
    if (body.name !== undefined && !String(body.name).trim()) fields.name = ['Обязательное поле.']
    if (body.items !== undefined) {
      const itemFields = validateTemplatePayload({ name: body.name ?? template.name, items: body.items })
      if (itemFields?.items) fields.items = itemFields.items
    }
    if (Object.keys(fields).length) return validationError('Проверьте поля формы', fields)
    if (body.name !== undefined) template.name = String(body.name).trim()
    if (body.items !== undefined) {
      template.items = body.items.map((item) => ({
        id: uuid(),
        name: String(item.name).trim(),
        category: item.category ?? 'другое',
        is_important: Boolean(item.is_important),
      }))
    }
    return json(packingTemplatePublic(template))
  }),

  http.delete('*/api/packing-tempaltes/:templateId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const template = db.packingTemplates.find(
      (item) =>
        item.id === params.templateId && (item.user_id === user.id || item.user_id === null),
    )
    if (!template) return notFound()
    if (template.user_id === null) return forbidden('Нельзя менять системные шаблоны')
    db.packingTemplates = db.packingTemplates.filter((item) => item.id !== template.id)
    return noContent()
  }),

  // --- media ---
  http.get('*/api/trips/:tripId/media/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const groups = new Map()
    const items = db.media
      .filter((item) => item.trip_id === trip.id)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    for (const item of items) {
      const key = item.day_id ?? null
      if (!groups.has(key)) {
        const day = key ? trip.days.find((d) => d.id === key) : null
        groups.set(key, {
          day_id: key,
          date: day?.date ?? null,
          title: day ? day.title ?? '' : 'Без дня',
          items: [],
        })
      }
      groups.get(key).items.push(mediaPublic(item))
    }
    return json(
      [...groups.values()].sort((a, b) => {
        if (a.date === null && b.date === null) return 0
        if (a.date === null) return 1
        if (b.date === null) return -1
        return String(a.date).localeCompare(String(b.date))
      }),
    )
  }),

  http.post('*/api/trips/:tripId/media/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const trip = ownedTrip(request, params.tripId)
    if (!trip) return notFound()
    const form = await parseFormData(request)
    if (!form) return validationError('Проверьте поля формы', { original_path: ['Обязательное поле.'] })
    const file = form.get('original_path')
    if (!file || typeof file === 'string') {
      return validationError('Проверьте поля формы', { original_path: ['Обязательное поле.'] })
    }
    if (file.size === 0) {
      return validationError('Проверьте поля формы', { original_path: ['Файл пустой.'] })
    }
    if (file.size > MAX_MEDIA_SIZE) {
      return validationError('Проверьте поля формы', { original_path: ['Файл больше 50 МБ.'] })
    }
    const kind = mediaKindFromFile(file)
    if (!kind) {
      return validationError('Проверьте поля формы', {
        original_path: ['Поддерживаются только JPEG, PNG и MP4.'],
      })
    }
    let dayId = form.get('day')
    if (dayId === '' || dayId === 'null') dayId = null
    let goalId = form.get('goal')
    if (goalId === '' || goalId === 'null') goalId = null
    if (dayId && !findDayInTrip(trip, dayId)) {
      return validationError('Проверьте поля формы', { day: ['День относится к другой поездке.'] })
    }
    if (goalId) {
      let goalDay = null
      for (const day of trip.days ?? []) {
        if ((day.goals ?? []).some((goal) => goal.id === goalId)) goalDay = day
      }
      if (!goalDay) {
        return validationError('Проверьте поля формы', { goal: ['Цель относится к другой поездке.'] })
      }
      if (dayId && dayId !== goalDay.id) {
        return validationError('Проверьте поля формы', { goal: ['Цель относится к другому дню.'] })
      }
      dayId = goalDay.id
    }
    const id = uuid()
    let originalPath = `original/${trip.id}/${id}${file.name ? file.name.slice(file.name.lastIndexOf('.')) : ''}`
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        originalPath = URL.createObjectURL(file)
      }
    } catch {
      // оставляем относительный путь
    }
    const item = {
      id,
      trip_id: trip.id,
      day_id: dayId ?? null,
      goal_id: goalId ?? null,
      kind,
      original_path: originalPath,
      thumb_path: kind === 'photo' ? originalPath : null,
      size_bytes: file.size ?? 0,
    }
    db.media.push(item)
    return json(mediaPublic(item), 201)
  }),

  http.delete('*/api/media/:mediaId/', async ({ request, params }) => {
    await LATENCY()
    const user = authUser(request)
    if (!user) return unauthorized()
    const item = db.media.find((entry) => entry.id === params.mediaId)
    if (!item) return notFound()
    const trip = db.trips.find((entry) => entry.id === item.trip_id && entry.user_id === user.id)
    if (!trip) return notFound()
    db.media = db.media.filter((entry) => entry.id !== item.id)
    return noContent()
  }),
]
