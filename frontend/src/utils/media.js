/**
 * Бэкенд отдаёт FileField-пути через DRF: при наличии request в контексте
 * сериализатор строит абсолютный URL, а при MEDIA_URL = "/" путь получается
 * без префикса /media/ (напр. "http://host/original/..." или
 * "https://host/api/trips/{id}/media/original/...").
 * Nginx раздаёт медиа из /media/, поэтому приводим любой вариант
 * ("original/...", "/original/...", ".../original/...") к "/media/original/...".
 */
export function mediaUrl(path) {
  if (!path) return null
  const value = String(path)
  if (/^(blob:|data:)/i.test(value)) return value

  let pathname = value
  const isAbsolute = /^https?:/i.test(value)
  if (isAbsolute) {
    try {
      pathname = new URL(value).pathname
    } catch {
      return value
    }
  }

  const stripLeading = (part) => part.replace(/^\/+/, '')

  const mediaIndex = pathname.lastIndexOf('/media/')
  if (mediaIndex !== -1) {
    return `/media/${stripLeading(pathname.slice(mediaIndex + '/media/'.length))}`
  }

  if (/^\/?media\//i.test(pathname)) {
    return `/${stripLeading(pathname)}`
  }

  // Пути хранилища из media.models: original/<trip>/<id>.<ext> и thumb/<trip>/<id>.jpg
  const storageMatch = /(?:^|\/)(original|thumb)\//i.exec(pathname)
  if (storageMatch) {
    const offset = storageMatch[0].startsWith('/') ? 1 : 0
    return `/media/${stripLeading(pathname.slice(storageMatch.index + offset))}`
  }

  if (isAbsolute) return value
  return `/media/${stripLeading(pathname)}`
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}
