import { api, unwrapList } from './client'

export const notificationsApi = {
  getPreferences: async () => {
    const res = await api.get('/notifications/preferences')
    return res.data
  },
  updatePreferences: async (payload) => {
    const res = await api.put('/notifications/preferences', payload)
    return res.data
  },
  getLog: async () => {
    const res = await api.get('/notifications/log')
    return unwrapList(res.data)
  },
  getPushKey: async () => {
    const res = await api.get('/push/public-key')
    return res.data
  },
  subscribePush: async (payload) => {
    const res = await api.post('/push/subscribe', payload)
    return res.data
  },
  unsubscribePush: async (endpoint) => {
    await api.delete('/push/subscribe', { data: { endpoint } })
  },
}
