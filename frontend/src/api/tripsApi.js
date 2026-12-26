import { api, unwrapList } from './client'

/**
 * trips API (architecture §7 trips). Бэкенд использует DRF DefaultRouter
 * с завершающим слэшем для /trips/ и /goals/, и пути без слэша для days/goals
 * создания — фронтенд повторяет фактические маршруты backend.
 */
export const tripsApi = {
  list: async (params) => {
    const res = await api.get('/trips/', { params })
    return unwrapList(res.data)
  },
  get: async (id) => {
    const res = await api.get(`/trips/${id}/`)
    return res.data
  },
  create: async (payload) => {
    const res = await api.post('/trips/', payload)
    return res.data
  },
  update: async (id, payload) => {
    const res = await api.patch(`/trips/${id}/`, payload)
    return res.data
  },
  remove: async (id) => {
    await api.delete(`/trips/${id}/`)
  },
  copy: async (id, payload) => {
    const res = await api.post(`/trips/${id}/copy/`, payload)
    return res.data
  },
  routeOptions: async (id) => {
    const res = await api.get(`/trips/${id}/route-options/`)
    return res.data
  },

  updateDay: async (tripId, dayId, payload) => {
    const res = await api.patch(`/trips/${tripId}/days/${dayId}/`, payload)
    return res.data
  },
  createGoal: async (tripId, dayId, payload) => {
    const res = await api.post(`/trips/${tripId}/days/${dayId}/goals/`, payload)
    return res.data
  },
  updateGoal: async (goalId, payload) => {
    const res = await api.patch(`/goals/${goalId}/`, payload)
    return res.data
  },
  deleteGoal: async (goalId) => {
    await api.delete(`/goals/${goalId}/`)
  },
}
