import { api, unwrapList } from './client'

export const mediaApi = {
  list: async (tripId) => {
    const res = await api.get(`/trips/${tripId}/media/`)
    return unwrapList(res.data)
  },
  upload: async (tripId, { file, day, goal, onUploadProgress }) => {
    const form = new FormData()
    form.append('original_path', file)
    if (day) form.append('day', day)
    if (goal) form.append('goal', goal)
    const res = await api.post(`/trips/${tripId}/media/`, form, {
      onUploadProgress: (event) => {
        if (!onUploadProgress) return
        const total = event.total || file.size || 0
        const percent = total ? Math.min(100, Math.round((event.loaded * 100) / total)) : 0
        onUploadProgress(percent)
      },
    })
    return res.data
  },
  remove: async (mediaId) => {
    await api.delete(`/media/${mediaId}/`)
  },
}
