import { describe, expect, it } from 'vitest'
import { useAuth } from '../stores/authStore'
import { demoSession, renderApp, screen } from '../test/renderApp'

describe('HTTP-слой · обновление access по refresh', () => {
  it('при 401 обновляет access и повторяет исходный запрос', async () => {
    const session = demoSession()
    renderApp('/', { auth: { ...session, access: 'expired-access' } })

    await screen.findByText('Нет путешествий', {}, { timeout: 3000 })
    expect(useAuth.getState().access).not.toBe('expired-access')
    expect(useAuth.getState().access).toMatch(/^mock-access-/)
  })
})
