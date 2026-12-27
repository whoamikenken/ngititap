import { useState, type FormEvent } from 'react'
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react'
import { ApiRequestError } from '../../lib/api'
import {
  AVAILABILITY_DAYS,
  bpsToPercentInput,
  percentInputToBps,
  STAFF_ROLE_LABELS,
  type AvailabilityDay,
  type AvailabilitySlot,
  type InviteStaffRequestPayload,
  type StaffRole,
  type StaffRosterMember,
  type UpdateStaffProfilePayload,
} from './rosterApi'

interface AvailabilityEditorProps {
  slots: AvailabilitySlot[]
  onChange: (next: AvailabilitySlot[]) => void
}

function AvailabilityScheduleEditor({ slots, onChange }: AvailabilityEditorProps) {
  function handleAddSlot() {
    const usedDays = new Set(slots.map((s) => s.day))
    const nextDay = AVAILABILITY_DAYS.find((d) => !usedDays.has(d)) ?? 'Mon'
    onChange([...slots, { day: nextDay, start: '09:00', end: '17:00' }])
  }

  function handleUpdateSlot(index: number, patch: Partial<AvailabilitySlot>) {
    onChange(slots.map((slot, idx) => (idx === index ? { ...slot, ...patch } : slot)))
  }

  function handleRemoveSlot(index: number) {
    onChange(slots.filter((_, idx) => idx !== index))
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
          Weekly Availability Schedule
        </span>
        <button
          type="button"
          onClick={handleAddSlot}
          disabled={slots.length >= 14}
          className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          Add Shift
        </button>
      </div>

      {slots.length === 0 ? (
        <p
          className="rounded-[10px] border border-dashed px-3 py-2.5 text-xs"
          style={{
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-muted)',
          }}
        >
          No recurring shifts set. Add weekly clinic hours for chair scheduling.
        </p>
      ) : (
        <div className="space-y-2">
          {slots.map((slot, idx) => (
            <div
              key={`${slot.day}-${idx}`}
              className="grid grid-cols-1 gap-2 rounded-[10px] border p-2.5 sm:grid-cols-12 sm:items-center"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <select
                aria-label={`Shift ${idx + 1} day`}
                value={slot.day}
                onChange={(e) =>
                  handleUpdateSlot(idx, { day: e.target.value as AvailabilityDay })
                }
                className="sm:col-span-3 rounded-[8px] border px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                {AVAILABILITY_DAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>

              <input
                type="time"
                aria-label={`Shift ${idx + 1} start time`}
                value={slot.start}
                onChange={(e) => handleUpdateSlot(idx, { start: e.target.value })}
                className="sm:col-span-4 rounded-[8px] border px-2.5 py-1.5 text-xs hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />

              <input
                type="time"
                aria-label={`Shift ${idx + 1} end time`}
                value={slot.end}
                onChange={(e) => handleUpdateSlot(idx, { end: e.target.value })}
                className="sm:col-span-4 rounded-[8px] border px-2.5 py-1.5 text-xs hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />

              <button
                type="button"
                onClick={() => handleRemoveSlot(idx)}
                aria-label={`Remove shift ${idx + 1}`}
                className="sm:col-span-1 flex h-8 w-8 items-center justify-center rounded-[8px] border justify-self-end"
                style={{
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-error)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function extractApiErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    const fieldMessages = Object.values(err.errors).flat().filter(Boolean)
    if (fieldMessages.length > 0) {
      return `${err.message} (${fieldMessages.join(' ')})`
    }
    return err.message
  }
  if (err instanceof Error) {
    return err.message
  }
  return 'Request failed. Please check your inputs and try again.'
}

interface InviteStaffModalProps {
  isOpen: boolean
  isPending: boolean
  onClose: () => void
  onSubmit: (payload: InviteStaffRequestPayload) => Promise<void>
}

export function InviteStaffModal({
  isOpen,
  isPending,
  onClose,
  onSubmit,
}: InviteStaffModalProps) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRole>('associate_dentist')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [prcLicense, setPrcLicense] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [commissionPct, setCommissionPct] = useState('35')
  const [chairAssignment, setChairAssignment] = useState('')
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([
    { day: 'Mon', start: '09:00', end: '17:00' },
  ])
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  if (!isOpen) return null

  async function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMessage(null)

    const invalidSlot = availability.find((s) => s.end <= s.start)
    if (invalidSlot) {
      setErrorMessage(
        `Availability end time must be after start time for ${invalidSlot.day}.`,
      )
      return
    }

    const payload: InviteStaffRequestPayload = {
      name: name.trim(),
      email: email.trim(),
      role,
      phone: phone.trim() ? phone.trim() : null,
      password: password.trim() ? password.trim() : null,
      prc_license_number: prcLicense.trim() ? prcLicense.trim() : null,
      specialty: specialty.trim() ? specialty.trim() : null,
      commission_rate_bps:
        role === 'receptionist' ? 0 : percentInputToBps(commissionPct),
      chair_assignment: chairAssignment.trim() ? chairAssignment.trim() : null,
      availability_json: availability,
    }

    try {
      await onSubmit(payload)
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-staff-modal-title"
    >
      <div
        className="w-full max-w-xl rounded-[18px] border p-5 sm:p-6 shadow-xl my-auto max-h-[90vh] overflow-y-auto space-y-5"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="invite-staff-modal-title"
              className="hc-font-display text-2xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Invite Practitioner or Staff
            </h3>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Add a dentist, hygienist, or front-desk member to this clinic tenant.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border"
            style={{
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-muted)',
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[12px] border p-3 text-xs font-semibold flex items-start gap-2"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              borderColor: 'var(--hc-error)',
              color: 'var(--hc-on-error-bg)',
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Full Name *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Paolo Reyes, DMD"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Work Email *</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="paolo@clinic.com"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Clinic Role *</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {STAFF_ROLE_LABELS[roleKey]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Mobile Number (PH)</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+639171234567"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>PRC License #</span>
              <input
                type="text"
                maxLength={64}
                value={prcLicense}
                onChange={(e) => setPrcLicense(e.target.value)}
                placeholder="PRC-0058120"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Specialty</span>
              <input
                type="text"
                maxLength={120}
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="Orthodontics & Dentofacial Orthopedics"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Commission Rate (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.25"
                disabled={role === 'receptionist'}
                value={role === 'receptionist' ? '0' : commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal hc-font-mono disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Chair Assignment</span>
              <input
                type="text"
                maxLength={64}
                value={chairAssignment}
                onChange={(e) => setChairAssignment(e.target.value)}
                placeholder="Chair 2"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
            <span>Initial Password (optional — auto-generated if left blank)</span>
            <input
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Leave blank to generate a secure temporary password"
              className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </label>

          <AvailabilityScheduleEditor slots={availability} onChange={setAvailability} />

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--hc-outline)' }}>
            <button
              type="button"
              onClick={onClose}
              className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
            >
              {isPending ? 'Sending Invite...' : 'Send Staff Invite'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

interface EditStaffProfileModalProps {
  member: StaffRosterMember | null
  activeOwnerCount: number
  isPending: boolean
  onClose: () => void
  onSubmit: (membershipId: string, payload: UpdateStaffProfilePayload) => Promise<void>
}

export function EditStaffProfileModal({
  member,
  activeOwnerCount,
  isPending,
  onClose,
  onSubmit,
}: EditStaffProfileModalProps) {
  const [role, setRole] = useState<StaffRole>(member?.role ?? 'associate_dentist')
  const [isActive, setIsActive] = useState<boolean>(member?.is_active ?? true)
  const [prcLicense, setPrcLicense] = useState<string>(member?.prc_license_number ?? '')
  const [specialty, setSpecialty] = useState<string>(member?.specialty ?? '')
  const [commissionPct, setCommissionPct] = useState<string>(
    bpsToPercentInput(member?.commission_rate_bps ?? 0),
  )
  const [chairAssignment, setChairAssignment] = useState<string>(
    member?.chair_assignment ?? '',
  )
  const [availability, setAvailability] = useState<AvailabilitySlot[]>(
    member?.availability_json ?? [],
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  if (!member) return null

  const isLastActiveOwner =
    member.role === 'owner' && member.is_active && activeOwnerCount <= 1

  async function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!member) return
    setErrorMessage(null)

    const invalidSlot = availability.find((s) => s.end <= s.start)
    if (invalidSlot) {
      setErrorMessage(
        `Availability end time must be after start time for ${invalidSlot.day}.`,
      )
      return
    }

    const payload: UpdateStaffProfilePayload = {
      role,
      is_active: isActive,
      prc_license_number: prcLicense.trim() ? prcLicense.trim() : null,
      specialty: specialty.trim() ? specialty.trim() : null,
      commission_rate_bps:
        role === 'receptionist' ? 0 : percentInputToBps(commissionPct),
      chair_assignment: chairAssignment.trim() ? chairAssignment.trim() : null,
      availability_json: availability,
    }

    try {
      await onSubmit(member.id, payload)
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-staff-modal-title"
    >
      <div
        className="w-full max-w-xl rounded-[18px] border p-5 sm:p-6 shadow-xl my-auto max-h-[90vh] overflow-y-auto space-y-5"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="edit-staff-modal-title"
              className="hc-font-display text-2xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Edit Practitioner Profile
            </h3>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {member.user?.name ?? 'Staff Member'} · {member.user?.email ?? ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border"
            style={{
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-muted)',
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {isLastActiveOwner && (
          <div
            className="rounded-[12px] border p-3 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--hc-warning-bg)',
              borderColor: 'var(--hc-warning)',
              color: 'var(--hc-on-warning-bg)',
            }}
          >
            <strong>Last Active Owner Protection:</strong> This account is the sole active clinic
            owner. Demoting or deactivating it is blocked by server policy (HTTP 422) until another
            active owner is assigned.
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[12px] border p-3 text-xs font-semibold flex items-start gap-2"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              borderColor: 'var(--hc-error)',
              color: 'var(--hc-on-error-bg)',
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Clinic Role</span>
              <select
                aria-label="Edit clinic role"
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {STAFF_ROLE_LABELS[roleKey]}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col justify-end pb-1">
              <label
                className="inline-flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <span>Active Clinic Membership</span>
              </label>
            </div>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>PRC License #</span>
              <input
                type="text"
                maxLength={64}
                value={prcLicense}
                onChange={(e) => setPrcLicense(e.target.value)}
                placeholder="PRC-0045128"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Specialty</span>
              <input
                type="text"
                maxLength={120}
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="General & Family Dentistry"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Commission Rate (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.25"
                disabled={role === 'receptionist'}
                value={role === 'receptionist' ? '0' : commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal hc-font-mono disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="block space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span>Chair Assignment</span>
              <input
                type="text"
                maxLength={64}
                value={chairAssignment}
                onChange={(e) => setChairAssignment(e.target.value)}
                placeholder="Chair 1"
                className="w-full rounded-[10px] border px-3 py-2 text-sm font-normal"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
          </div>

          <AvailabilityScheduleEditor slots={availability} onChange={setAvailability} />

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--hc-outline)' }}>
            <button
              type="button"
              onClick={onClose}
              className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
            >
              {isPending ? 'Saving Changes...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
