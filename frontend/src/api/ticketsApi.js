import { api, unwrapList } from './client'

export const ticketsApi = {
  list: async (tripId) => {
    const res = await api.get(`/trips/${tripId}/tickets/`)
    return unwrapList(res.data)
  },
  create: async (tripId, payload) => {
    const res = await api.post(`/trips/${tripId}/tickets/`, payload)
    return res.data
  },
  update: async (ticketId, payload) => {
    const res = await api.patch(`/tickets/${ticketId}/`, payload)
    return res.data
  },
  remove: async (ticketId) => {
    await api.delete(`/tickets/${ticketId}/`)
  },
  extract: async ({ text, file }) => {
    if (file) {
      const form = new FormData()
      form.append('file', file)
      const res = await api.post('/tickets/extract/', form)
      return res.data
    }
    const res = await api.post('/tickets/extract/', { text })
    return res.data
  },
  extractResult: async (taskId) => {
    const res = await api.get(`/tickets/extract/${taskId}/`)
    return res.data
  },
}
