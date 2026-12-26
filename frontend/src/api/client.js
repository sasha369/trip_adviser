import axios from 'axios'
import i18n from '../i18n'

/*
 * HTTP-слой (architecture §7/§9): Axios, интерсепторы JWT-refresh и request-id.
 * Клиент не знает о store — зависимости подключаются через configureApi()
 * в main.jsx, чтобы не было циклических импортов.
 */

const tokenProvider = { current: () => null }
let refreshAction = null
let onUnauthorized = null
let refreshPromise = null

export function configureApi({ getToken, refresh, unauthorized }) {
  if (getToken) tokenProvider.current = getToken
  if (refresh) refreshAction = refresh
  if (unauthorized) onUnauthorized = unauthorized
}

/** Один общий refresh для параллельных 401, чтобы не дёргать /auth/refresh пачкой. */
function refreshAccess() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        return await refreshAction()
      } catch (error) {
        onUnauthorized?.(error)
        return null
      } finally {
        refreshPromise = null
      }
    })()
  }
  return refreshPromise
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  timeout: 20000,
})

/** Язык интерфейса для Django LocaleMiddleware (gettext на бэкенде). */
function currentLanguage() {
  return String(i18n.resolvedLanguage || i18n.language || 'ru').startsWith('en')
    ? 'en'
    : 'ru'
}

api.interceptors.request.use((config) => {
  const token = tokenProvider.current()
  if (token) config.headers.Authorization = `Bearer ${token}`
  config.headers['Accept-Language'] = currentLanguage()
  // request-id (§9 observability): клиент ставит id, бэкенд прокидывает его в логи/Celery
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    config.headers['X-Request-Id'] = crypto.randomUUID()
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config ?? {}
    const status = error.response?.status
    const isAuthPath = String(original.url ?? '').includes('/auth/')

    // Обновление access по refresh и однократный ретрай исходного запроса (§7 refresh)
    if (status === 401 && refreshAction && !original._retried && !isAuthPath) {
      original._retried = true
      const refreshed = await refreshAccess()
      if (refreshed) return api(original)
    } else if (status === 401 && !isAuthPath) {
      onUnauthorized?.(error)
    }

    return Promise.reject(error)
  },
)

/**
 * Единый формат ошибок §9: {code, detail, fields}.
 * Возвращает нормализованный объект для UI: инлайн-ошибки полей + alert-текст.
 * DRF может вернуть в поле массив строк — приводим к строке.
 */
function fieldMessage(value) {
  if (value == null) return undefined
  if (Array.isArray(value)) return value.map(String).join(' ')
  if (typeof value === 'object') return Object.values(value).map(fieldMessage).filter(Boolean).join(' ')
  return String(value)
}

/** Не показываем HTML-страницы ошибок (nginx/прокси) как текст ошибки. */
function plainText(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.startsWith('<')) return null
  return trimmed
}

/** Коды ошибок, текст для которых задаёт фронтенд (локальная локализация). */
const ERROR_CODE_KEYS = {
  service_unavailable: 'common.service_unavailable',
}

export function extractError(error) {
  const body = error?.response?.data
  const normalized = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const fields = {}
  if (normalized.fields && typeof normalized.fields === 'object' && !Array.isArray(normalized.fields)) {
    for (const [key, value] of Object.entries(normalized.fields)) {
      const message = fieldMessage(value)
      if (message) fields[key] = message
    }
  } else if (Array.isArray(normalized.fields)) {
    fields.non_field_errors = fieldMessage(normalized.fields)
  }
  const codeMessage = ERROR_CODE_KEYS[normalized.code]
    ? i18n.t(ERROR_CODE_KEYS[normalized.code])
    : null
  const detail =
    codeMessage ||
    plainText(normalized.detail) ||
    fieldMessage(normalized.detail) ||
    plainText(body) ||
    (Array.isArray(body) ? fieldMessage(body) : null) ||
    (error?.code === 'ECONNABORTED' || !error?.response
      ? i18n.t('common.network_error')
      : i18n.t('common.request_error'))
  return {
    code: normalized.code ?? 'network_error',
    detail,
    fields,
    status: error?.response?.status ?? 0,
  }
}

/** DRF list может быть как массивом, так и страницей {count, results}. */
export function unwrapList(data) {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}
