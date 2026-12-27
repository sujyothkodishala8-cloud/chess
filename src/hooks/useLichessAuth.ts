import { useEffect, useState } from 'react'
import { hasLichessAccess, subscribeLichessAuth } from '../lib/lichess'

/**
 * Reactive Lichess access state.
 *
 * Local dev always has access (the server holds the token). On GitHub Pages it is
 * true only after the user has logged in with Lichess in this browser. `version`
 * increases on every login/logout event so pages can also refresh error messages.
 */
export function useLichessAuth(): { hasAccess: boolean; version: number } {
  const [state, setState] = useState(() => ({ hasAccess: hasLichessAccess(), version: 0 }))

  useEffect(
    () =>
      subscribeLichessAuth(() =>
        setState((prev) => ({ hasAccess: hasLichessAccess(), version: prev.version + 1 })),
      ),
    [],
  )

  return state
}
