import { describe, expect, it } from 'vitest'
import { mediaUrl } from '../utils/media'

describe('mediaUrl', () => {
  it('превращает относительный путь хранилища в /media/...', () => {
    expect(mediaUrl('original/trip-id/media-id.png')).toBe('/media/original/trip-id/media-id.png')
    expect(mediaUrl('/original/trip-id/media-id.png')).toBe('/media/original/trip-id/media-id.png')
    expect(mediaUrl('thumb/trip-id/media-id.jpg')).toBe('/media/thumb/trip-id/media-id.jpg')
  })

  it('исправляет абсолютный URL, построенный DRF от пути API-запроса', () => {
    expect(
      mediaUrl(
        'https://trip.example/api/trips/trip-id/media/original/trip-id/media-id.png',
      ),
    ).toBe('/media/original/trip-id/media-id.png')
    expect(
      mediaUrl('http://backend:8000/api/trips/trip-id/media/thumb/trip-id/media-id.jpg'),
    ).toBe('/media/thumb/trip-id/media-id.jpg')
  })

  it('исправляет абсолютный URL с MEDIA_URL="/" (без /media/ в пути)', () => {
    expect(
      mediaUrl('http://127.0.0.1/original/trip-id/media-id.jpg'),
    ).toBe('/media/original/trip-id/media-id.jpg')
    expect(
      mediaUrl('https://trip.example/thumb/trip-id/media-id.jpg'),
    ).toBe('/media/thumb/trip-id/media-id.jpg')
  })

  it('не дублирует /media/ и сохраняет blob/data/внешние ссылки', () => {
    expect(mediaUrl('/media/original/trip-id/media-id.png')).toBe(
      '/media/original/trip-id/media-id.png',
    )
    expect(mediaUrl('blob:http://localhost/abc')).toBe('blob:http://localhost/abc')
    expect(mediaUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(mediaUrl('https://cdn.example.com/photo.png')).toBe('https://cdn.example.com/photo.png')
    expect(mediaUrl(null)).toBeNull()
  })
})
