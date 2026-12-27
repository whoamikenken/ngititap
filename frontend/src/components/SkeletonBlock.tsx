export interface SkeletonBlockProps {
  /** Visual geometry preset matching the loaded content */
  variant?: 'rows' | 'cards' | 'table' | 'block'
  /** Number of placeholder rows or cards */
  count?: number
  /** Grid column classes when variant="cards" */
  gridClassName?: string
  /** Optional height class override for each skeleton item */
  itemHeightClassName?: string
  /** Accessible status message for assistive technology */
  label?: string
  /** Additional container classes */
  className?: string
}

export function SkeletonBlock({
  variant = 'rows',
  count = 4,
  gridClassName = 'grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3',
  itemHeightClassName,
  label = 'Loading content...',
  className = '',
}: SkeletonBlockProps) {
  const items = Array.from({ length: Math.max(1, count) }, (_, index) => index)

  if (variant === 'block') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-live="polite"
        className={`animate-pulse rounded-[14px] border p-4 ${itemHeightClassName ?? 'h-32'} ${className}`}
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <span className="sr-only">{label}</span>
        <div
          className="h-4 w-1/3 rounded-md"
          style={{ backgroundColor: 'var(--hc-surface-high)' }}
        />
        <div
          className="mt-3 h-3 w-2/3 rounded-md"
          style={{ backgroundColor: 'var(--hc-surface-mid)' }}
        />
        <div
          className="mt-2 h-3 w-1/2 rounded-md"
          style={{ backgroundColor: 'var(--hc-surface-mid)' }}
        />
      </div>
    )
  }

  if (variant === 'cards') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-live="polite"
        className={`grid ${gridClassName} ${className}`}
      >
        <span className="sr-only">{label}</span>
        {items.map((idx) => (
          <div
            key={idx}
            className={`animate-pulse rounded-[14px] border p-4 space-y-3 ${itemHeightClassName ?? 'min-h-[120px]'}`}
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div
                className="h-4 w-2/5 rounded-md"
                style={{ backgroundColor: 'var(--hc-surface-high)' }}
              />
              <div
                className="h-5 w-16 rounded-full"
                style={{ backgroundColor: 'var(--hc-surface-mid)' }}
              />
            </div>
            <div
              className="h-3.5 w-3/4 rounded-md"
              style={{ backgroundColor: 'var(--hc-surface-mid)' }}
            />
            <div
              className="h-3 w-1/2 rounded-md"
              style={{ backgroundColor: 'var(--hc-surface-low)' }}
            />
          </div>
        ))}
      </div>
    )
  }

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-live="polite"
        className={`overflow-hidden rounded-[14px] border ${className}`}
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <span className="sr-only">{label}</span>
        <div
          className="grid grid-cols-12 gap-3 border-b px-4 py-3"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div
            className="col-span-4 h-3 rounded"
            style={{ backgroundColor: 'var(--hc-surface-high)' }}
          />
          <div
            className="col-span-3 h-3 rounded"
            style={{ backgroundColor: 'var(--hc-surface-high)' }}
          />
          <div
            className="col-span-3 h-3 rounded"
            style={{ backgroundColor: 'var(--hc-surface-high)' }}
          />
          <div
            className="col-span-2 h-3 rounded"
            style={{ backgroundColor: 'var(--hc-surface-high)' }}
          />
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--hc-outline)' }}>
          {items.map((idx) => (
            <div
              key={idx}
              className={`animate-pulse grid grid-cols-12 items-center gap-3 px-4 py-3.5 ${itemHeightClassName ?? ''}`}
              style={{ borderColor: 'var(--hc-outline)' }}
            >
              <div
                className="col-span-4 h-4 rounded-md"
                style={{ backgroundColor: 'var(--hc-surface-high)' }}
              />
              <div
                className="col-span-3 h-3.5 rounded-md"
                style={{ backgroundColor: 'var(--hc-surface-mid)' }}
              />
              <div
                className="col-span-3 h-3.5 rounded-md"
                style={{ backgroundColor: 'var(--hc-surface-mid)' }}
              />
              <div
                className="col-span-2 h-7 rounded-full"
                style={{ backgroundColor: 'var(--hc-surface-low)' }}
              />
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={`space-y-3 ${className}`}
    >
      <span className="sr-only">{label}</span>
      {items.map((idx) => (
        <div
          key={idx}
          className={`animate-pulse flex items-center justify-between gap-4 rounded-[12px] border px-4 py-3.5 ${itemHeightClassName ?? 'min-h-[64px]'}`}
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex-1 space-y-2">
            <div
              className="h-4 w-1/3 rounded-md"
              style={{ backgroundColor: 'var(--hc-surface-high)' }}
            />
            <div
              className="h-3 w-3/5 rounded-md"
              style={{ backgroundColor: 'var(--hc-surface-mid)' }}
            />
          </div>
          <div
            className="h-8 w-24 shrink-0 rounded-full"
            style={{ backgroundColor: 'var(--hc-surface-low)' }}
          />
        </div>
      ))}
    </div>
  )
}
