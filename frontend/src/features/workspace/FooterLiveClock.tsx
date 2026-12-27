import { memo, useEffect, useState } from 'react'

export const FooterLiveClock = memo(function FooterLiveClock() {
  const [now, setNow] = useState<Date>(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const footerDateTimeLabel = `${now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })} · ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })}`

  return (
    <p className="hc-font-mono tabular-nums text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
      {footerDateTimeLabel}
    </p>
  )
})
