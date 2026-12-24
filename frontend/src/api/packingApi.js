import { api, unwrapList } from './client'

/**
 * packing API (architecture §7 packing). В backend пути /packing/{id} и
 * /packing-templates/ без завершающего слэша, а detail шаблона исторически
 * называется /packing-tempaltes/{id}/ — повторяем фактические маршруты.
 */
export const packingApi = {
  listItems: async (tripId) => {
    const res = await api.get(`/trips/${tripId}/packing`)
    return unwrapList(res.data)
  },
  createItem: async (tripId, payload) => {
    const res = await api.post(`/trips/${tripId}/packing`, payload)
    return res.data
  },
  updateItem: async (itemId, payload) => {
    const res = await api.patch(`/packing/${itemId}`, payload)
    return res.data
  },
  deleteItem: async (itemId) => {
    await api.delete(`/packing/${itemId}`)
  },

  listTemplates: async () => {
    const res = await api.get('/packing-templates/')
    return unwrapList(res.data)
  },
  createTemplate: async (payload) => {
    const res = await api.post('/packing-templates/', payload)
    return res.data
  },
  updateTemplate: async (templateId, payload) => {
    const res = await api.patch(`/packing-tempaltes/${templateId}/`, payload)
    return res.data
  },
  deleteTemplate: async (templateId) => {
    await api.delete(`/packing-tempaltes/${templateId}/`)
  },
}
