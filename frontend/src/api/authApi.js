import { api } from './client'

/** accounts — contracts: architecture.md §7 accounts. */
export const authApi = {
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  refresh: (refresh) => api.post('/auth/refresh', { refresh }),
  requestReset: (email) => api.post('/auth/reset', { email }),
  confirmReset: ({ token, password }) => api.post('/auth/reset/confirm', { token, password }),
  getProfile: () => api.get('/profile'),
  updateProfile: (payload) => api.patch('/profile', payload),

  travelers: {
    list: async () => {
      const res = await api.get('/travelers')
      return res.data
    },
    create: async (payload) => {
      const res = await api.post('/travelers', payload)
      return res.data
    },
    update: async (id, payload) => {
      const res = await api.patch(`/travelers/${id}`, payload)
      return res.data
    },
    remove: async (id) => {
      await api.delete(`/travelers/${id}`)
    },
  },
}
