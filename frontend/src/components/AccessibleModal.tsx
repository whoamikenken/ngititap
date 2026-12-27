import {
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return nodes.filter((el) => {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
      return false
    }
    const style = window.getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden'
  })
}

export interface AccessibleModalProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-modal' | 'aria-labelledby'> {
  isOpen: boolean
  onClose: () => void
  titleId?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  closeOnBackdropClick?: boolean
  closeOnEscape?: boolean
  initialFocusRef?: RefObject<HTMLElement | null>
  overlayClassName?: string
  overlayStyle?: CSSProperties
  children: ReactNode
}

export function AccessibleModal({
  isOpen,
  onClose,
  titleId,
  ariaLabel,
  ariaDescribedBy,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  initialFocusRef,
  overlayClassName,
  overlayStyle,
  className,
  style,
  children,
  ...rest
}: AccessibleModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const mouseDownOnBackdropRef = useRef(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen) return

    const active = document.activeElement
    previousFocusRef.current = active instanceof HTMLElement ? active : null

    const container = dialogRef.current
    if (container && !container.contains(document.activeElement)) {
      const target =
        initialFocusRef?.current ??
        getFocusableElements(container)[0] ??
        container
      target.focus({ preventScroll: true })
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && closeOnEscape) {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current)
        if (focusables.length === 0) {
          event.preventDefault()
          dialogRef.current.focus()
          return
        }

        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const current = document.activeElement as HTMLElement | null

        if (event.shiftKey) {
          if (!current || current === first || !dialogRef.current.contains(current)) {
            event.preventDefault()
            last.focus()
          }
        } else if (!current || current === last || !dialogRef.current.contains(current)) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      const prev = previousFocusRef.current
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus({ preventScroll: true })
      }
      previousFocusRef.current = null
    }
  }, [isOpen, closeOnEscape, initialFocusRef])

  if (!isOpen) return null

  function handleBackdropMouseDown(event: MouseEvent<HTMLDivElement>) {
    mouseDownOnBackdropRef.current = event.target === event.currentTarget
  }

  function handleBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (
      closeOnBackdropClick &&
      mouseDownOnBackdropRef.current &&
      event.target === event.currentTarget
    ) {
      onCloseRef.current()
    }
    mouseDownOnBackdropRef.current = false
  }

  const mergedClassName =
    overlayClassName ??
    className ??
    'fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto'

  const mergedStyle: CSSProperties = overlayStyle ??
    style ?? { backgroundColor: 'rgba(23, 19, 15, 0.56)' }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-label={!titleId ? ariaLabel : undefined}
      aria-describedby={ariaDescribedBy}
      className={`${mergedClassName} focus:outline-none`}
      style={mergedStyle}
      onMouseDown={handleBackdropMouseDown}
      onClick={handleBackdropClick}
      {...rest}
    >
      {children}
    </div>
  )
}
