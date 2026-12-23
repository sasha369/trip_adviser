import { Toaster } from 'sonner'
import { useTheme } from '../stores/themeStore'

/** Тосты следуют выбранной теме и не перекрывают шапку. */
export function AppToaster() {
  const theme = useTheme((s) => s.theme)
  return <Toaster position="bottom-right" theme={theme} />
}
