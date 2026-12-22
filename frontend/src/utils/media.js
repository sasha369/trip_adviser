/**
 * Бэкенд отдаёт FileField-пути без MEDIA_URL (напр. "original/...").
 * Nginx раздаёт медиа из /media/, поэтому добавляем префикс, если его нет.
 */
export function mediaUrl(path) {
  if (!path) return null
  const value = String(path)
  if (/^(https?:|blob:|data:|\/)/i.test(value)) return value
  return `/media/${value.replace(/^\/+/, '')}`
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}
