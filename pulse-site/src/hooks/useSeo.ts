import { useEffect } from 'react'
import { BRAND } from '../config/site'

/** Sets document title and meta description per page. */
export function useSeo(title: string, description?: string) {
  useEffect(() => {
    document.title = title ? `${title} — ${BRAND.name}` : `${BRAND.name} — AI voice agents for calls, leads and bookings`
    if (description) {
      let m = document.querySelector<HTMLMetaElement>('meta[name="description"]')
      if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.appendChild(m) }
      m.content = description
    }
  }, [title, description])
}
