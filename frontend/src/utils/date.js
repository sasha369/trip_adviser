import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import 'dayjs/locale/ru'

dayjs.extend(utc)
dayjs.locale('ru')

export function setDateLocale(lng) {
  dayjs.locale(lng === 'en' ? 'en' : 'ru')
}

export function formatDate(value) {
  if (!value) return ''
  return dayjs(value).format('DD.MM.YYYY')
}

export function formatDateLong(value) {
  if (!value) return ''
  return dayjs(value).format('D MMMM YYYY')
}

export function formatDateShort(value) {
  if (!value) return ''
  return dayjs(value).format('D MMM')
}

export function weekdayName(value, short = false) {
  if (!value) return ''
  return dayjs(value).format(short ? 'dd' : 'dddd')
}

export function formatDateTime(iso) {
  if (!iso) return ''
  return dayjs.utc(iso).format('DD.MM.YYYY HH:mm')
}

export function formatDateTimeShort(iso) {
  if (!iso) return ''
  return dayjs.utc(iso).format('DD.MM HH:mm')
}

// datetime-local <-> API. Бэкенд работает в UTC; отправляем наивную строку
// YYYY-MM-DDTHH:mm, чтобы дата билета совпадала с датой в форме и не
// смещалась из-за локального часового пояса браузера.
export function toInputDateTime(iso) {
  if (!iso) return ''
  return dayjs.utc(iso).format('YYYY-MM-DDTHH:mm')
}

export function fromInputDateTime(value) {
  if (!value) return null
  return String(value).slice(0, 16)
}

export function diffMinutes(fromIso, toIso) {
  return dayjs.utc(toIso).diff(dayjs.utc(fromIso), 'minute')
}

export function todayIso() {
  return dayjs().format('YYYY-MM-DD')
}

export function daysUntil(dateStr) {
  if (!dateStr) return null
  return dayjs(dateStr).startOf('day').diff(dayjs().startOf('day'), 'day')
}

export function isWithinDays(dateStr, days) {
  const left = daysUntil(dateStr)
  return left !== null && left >= 0 && left <= days
}

export { dayjs }
