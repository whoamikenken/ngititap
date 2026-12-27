import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  CalendarClock,
  Camera,
  CheckCircle2,
  KeyRound,
  Pencil,
  Search,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
} from 'lucide-react'
import { ApiRequestError } from '../../lib/api'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import { EditStaffProfileModal, InviteStaffModal } from './RosterModals'
import {
  fetchClinicDentists,
  fetchStaffRoster,
  formatCommissionRate,
  inviteStaffMember,
  isPractitionerRole,
  STAFF_ROLE_LABELS,
  updateStaffProfile,
  uploadStaffAvatar,
  type InviteStaffRequestPayload,
  type StaffRole,
  type StaffRosterMember,
  type UpdateStaffProfilePayload,
} from './rosterApi'

const BASE_SPECIALTY_PILLS = ['All', 'General', 'Oral Surgery', 'Orthodontics'] as const

function getInitials(name: string | null | undefined): string {
  if (!name) return 'DR'
  const parts = name
    .replace(/^dr\.?\s*/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'DR'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function matchesSpecialtyFilter(specialty: string | null | undefined, filter: string): boolean {
  if (filter === 'All') return true
  const val = (specialty ?? 'General Dentistry').toLowerCase()
  const needle = filter.toLowerCase()
  if (needle === 'general') return val.includes('general') || val.includes('restorative') || val.includes('family')
  if (needle === 'oral surgery') return val.includes('surg') || val.includes('implant')
  if (needle === 'orthodontics') return val.includes('ortho')
  return val.includes(needle)
}

function getRoleBadgeStyle(role: StaffRole): { bg: string; fg: string } {
  switch (role) {
    case 'owner':
      return {
        bg: 'var(--hc-primary-container)',
        fg: 'var(--hc-on-primary-container)',
      }
    case 'associate_dentist':
      return {
        bg: 'var(--hc-secondary-container)',
        fg: 'var(--hc-on-secondary-container)',
      }
    case 'hygienist':
      return {
        bg: 'var(--hc-success-bg)',
        fg: 'var(--hc-on-success-bg)',
      }
    default:
      return {
        bg: 'var(--hc-surface-high)',
        fg: 'var(--hc-on-surface)',
      }
  }
}

export function DentistsRosterView({
  token,
  clinicSlug,
  clinicName,
  role,
  onNavigateTab,
}: WorkspaceModuleViewProps) {
  const isOwner = role === 'owner'
  const queryClient = useQueryClient()

  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all')
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('All')
  const [uploadingMemberId, setUploadingMemberId] = useState<string | null>(null)
  const [showInactive, setShowInactive] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<StaffRosterMember | null>(null)
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error'
    message: string
    temporaryPassword?: string | null
  } | null>(null)

  const staffQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'roster', 'staff'],
    queryFn: () => fetchStaffRoster(token, clinicSlug),
    enabled: Boolean(token && clinicSlug && isOwner),
  })

  const dentistsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'roster', 'dentists'],
    queryFn: () => fetchClinicDentists(token, clinicSlug),
    enabled: Boolean(token && clinicSlug && !isOwner),
  })

  const inviteMutation = useMutation({
    mutationFn: (payload: InviteStaffRequestPayload) =>
      inviteStaffMember(token, clinicSlug, payload),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'roster'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'staff'],
      })
      setInviteOpen(false)
      setActionBanner({
        tone: 'success',
        message: res.message,
        temporaryPassword: res.temporary_password,
      })
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      membershipId,
      payload,
    }: {
      membershipId: string
      payload: UpdateStaffProfilePayload
    }) => updateStaffProfile(token, clinicSlug, membershipId, payload),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'roster'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'staff'],
      })
      setEditingMember(null)
      setActionBanner({
        tone: 'success',
        message: res.message,
      })
    },
    onError: (err) => {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to update staff membership.'
      setActionBanner({
        tone: 'error',
        message: msg,
      })
    },
  })

  const avatarMutation = useMutation({
    mutationFn: ({ membershipId, file }: { membershipId: string; file: File }) => {
      setUploadingMemberId(membershipId)
      return uploadStaffAvatar(token, clinicSlug, membershipId, file)
    },
    onSuccess: async (res) => {
      setUploadingMemberId(null)
      await queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'roster'],
      })
      setActionBanner({
        tone: 'success',
        message: res.message || 'Practitioner photo updated.',
      })
    },
    onError: (err) => {
      setUploadingMemberId(null)
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to upload practitioner photo.'
      setActionBanner({
        tone: 'error',
        message: msg,
      })
    },
  })

  const specialtyPills = useMemo(() => {
    const pills = new Set<string>(BASE_SPECIALTY_PILLS)
    const source = isOwner
      ? (staffQuery.data?.data ?? []).map((m) => m.specialty)
      : (dentistsQuery.data?.data ?? []).map((d) => d.specialty)
    for (const raw of source) {
      const cleaned = raw?.trim()
      if (!cleaned) continue
      const lower = cleaned.toLowerCase()
      if (
        !lower.includes('general') &&
        !lower.includes('surg') &&
        !lower.includes('ortho')
      ) {
        pills.add(cleaned)
      }
    }
    return Array.from(pills)
  }, [isOwner, staffQuery.data?.data, dentistsQuery.data?.data])

  const filteredStaff = useMemo(() => {
    const list = staffQuery.data?.data ?? []
    const needle = searchQuery.trim().toLowerCase()
    return list.filter((member) => {
      if (!showInactive && !member.is_active) return false
      if (roleFilter !== 'all' && member.role !== roleFilter) return false
      if (!matchesSpecialtyFilter(member.specialty, specialtyFilter)) return false
      if (!needle) return true
      const haystack = [
        member.user?.name ?? '',
        member.user?.email ?? '',
        member.prc_license_number ?? '',
        member.specialty ?? '',
        member.chair_assignment ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [staffQuery.data?.data, searchQuery, roleFilter, specialtyFilter, showInactive])

  const filteredDentists = useMemo(() => {
    const list = dentistsQuery.data?.data ?? []
    const needle = searchQuery.trim().toLowerCase()
    return list.filter((doc) => {
      if (roleFilter !== 'all' && doc.role !== roleFilter) return false
      if (!matchesSpecialtyFilter(doc.specialty, specialtyFilter)) return false
      if (!needle) return true
      const haystack = [
        doc.name ?? '',
        doc.prc_license_number ?? '',
        doc.specialty ?? '',
        doc.chair_assignment ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [dentistsQuery.data?.data, searchQuery, roleFilter, specialtyFilter])

  const activeOwnerCount = staffQuery.data?.meta.active_owner_count ?? 1

  function handleQuickToggleActive(member: StaffRosterMember) {
    setActionBanner(null)
    updateMutation.mutate({
      membershipId: member.id,
      payload: { is_active: !member.is_active },
    })
  }

  function handleQuickRoleChange(member: StaffRosterMember, nextRole: StaffRole) {
    if (nextRole === member.role) return
    setActionBanner(null)
    updateMutation.mutate({
      membershipId: member.id,
      payload: { role: nextRole },
    })
  }

  // Non-owner read-only directory
  if (!isOwner) {
    return (
      <div className="mt-6 space-y-6">
        <section
          className="rounded-[16px] border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="space-y-1">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
              Clinical Practitioners Directory
            </span>
            <h2
              className="hc-font-display text-2xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {clinicName} Dentists &amp; Hygienists
            </h2>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Active PRC credentials, chair assignments, and weekly clinical hours (read-only).
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('schedule')}
            className="hc-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold self-start sm:self-center shrink-0"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            Open Schedule &amp; Queue
          </button>
        </section>

        {/* Search & Specialty Filter Pills */}
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--hc-on-muted)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, PRC #, specialty, or chair..."
                aria-label="Search clinic practitioners"
                className="w-full rounded-full border pl-9 pr-4 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>
            <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {filteredDentists.length} active practitioner{filteredDentists.length === 1 ? '' : 's'}
            </span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter by specialty"
          >
            {specialtyPills.map((pill) => {
              const active = specialtyFilter === pill
              return (
                <button
                  key={pill}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSpecialtyFilter(pill)}
                  className="rounded-full border px-3 py-1 text-xs font-bold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--hc-primary)' : 'var(--hc-surface-low)',
                    color: active ? 'var(--hc-on-primary)' : 'var(--hc-on-surface)',
                    borderColor: active ? 'var(--hc-primary)' : 'var(--hc-outline)',
                  }}
                >
                  {pill}
                </button>
              )
            })}
          </div>
        </div>

        {dentistsQuery.isError && (
          <div
            role="alert"
            className="rounded-[14px] border p-4 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              borderColor: 'var(--hc-error)',
              color: 'var(--hc-on-error-bg)',
            }}
          >
            Unable to load clinic practitioners directory.
          </div>
        )}

        {dentistsQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-44 rounded-[16px] border animate-pulse"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              />
            ))}
          </div>
        ) : filteredDentists.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredDentists.map((doc) => {
              const badge = getRoleBadgeStyle(doc.role)
              return (
                <article
                  key={doc.user_id}
                  className="rounded-[16px] border p-5 space-y-3.5"
                  style={{
                    backgroundColor: 'var(--hc-card)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {doc.avatar_url ? (
                        <img
                          src={doc.avatar_url}
                          alt={doc.name ?? 'Clinic Practitioner'}
                          className="h-11 w-11 rounded-full object-cover border shrink-0"
                          style={{ borderColor: 'var(--hc-outline)' }}
                        />
                      ) : (
                        <div
                          className="flex h-11 w-11 items-center justify-center rounded-full text-xs font-bold shrink-0"
                          style={{
                            backgroundColor: 'var(--hc-primary-container)',
                            color: 'var(--hc-on-primary-container)',
                          }}
                          aria-hidden="true"
                        >
                          {getInitials(doc.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3
                          className="hc-font-display text-xl font-bold truncate"
                          style={{ color: 'var(--hc-on-surface)' }}
                        >
                          {doc.name ?? 'Clinic Practitioner'}
                        </h3>
                        <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                          {doc.specialty ?? 'General Dentistry'}
                        </p>
                      </div>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0"
                      style={{ backgroundColor: badge.bg, color: badge.fg }}
                    >
                      {STAFF_ROLE_LABELS[doc.role]}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs">
                    <span
                      className="inline-flex items-center gap-1.5 hc-font-mono"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      <Award className="h-3.5 w-3.5" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                      {doc.prc_license_number ?? 'PRC not listed'}
                    </span>
                    <span style={{ color: 'var(--hc-on-muted)' }}>
                      Chair: <strong style={{ color: 'var(--hc-on-surface)' }}>{doc.chair_assignment ?? 'Floating'}</strong>
                    </span>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--hc-outline)' }}>
                    <p
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      Weekly Availability
                    </p>
                    {doc.availability_json.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {doc.availability_json.map((slot, idx) => (
                          <span
                            key={`${slot.day}-${slot.start}-${idx}`}
                            className="rounded-full border px-2.5 py-0.5 text-[11px] hc-font-mono"
                            style={{
                              backgroundColor: 'var(--hc-surface-low)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          >
                            {slot.day} {slot.start}–{slot.end}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                        By clinic schedule
                      </p>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div
            className="rounded-[16px] border border-dashed p-8 text-center"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <p className="text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
              No matching practitioners found
            </p>
          </div>
        )}
      </div>
    )
  }

  // Owner full roster management view
  const staffList = staffQuery.data?.data ?? []
  const activePractitionersCount = staffList.filter(
    (m) => m.is_active && isPractitionerRole(m.role),
  ).length
  const assignedChairsCount = new Set(
    staffList
      .filter((m) => m.is_active && m.chair_assignment)
      .map((m) => m.chair_assignment?.trim().toLowerCase()),
  ).size

  return (
    <div className="mt-6 space-y-6">
      {/* Header Banner */}
      <section
        className="rounded-[16px] border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="space-y-1">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              color: 'var(--hc-on-primary-container)',
            }}
          >
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
            Dentists &amp; Staff Roster
          </span>
          <h2
            className="hc-font-display text-2xl font-bold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            {clinicName} Provider &amp; Team Directory
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            Manage PRC license numbers, specialties, commission percentages, chair assignments, and
            weekly availability schedules.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setActionBanner(null)
            setInviteOpen(true)
          }}
          className="hc-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold self-start sm:self-center shrink-0"
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Invite Practitioner / Staff
        </button>
      </section>

      {/* Action / Temporary Password Banner */}
      {actionBanner && (
        <div
          role={actionBanner.tone === 'error' ? 'alert' : 'status'}
          className="rounded-[14px] border p-4 space-y-2"
          style={{
            backgroundColor:
              actionBanner.tone === 'error' ? 'var(--hc-error-bg)' : 'var(--hc-success-bg)',
            borderColor:
              actionBanner.tone === 'error' ? 'var(--hc-error)' : 'var(--hc-success)',
            color:
              actionBanner.tone === 'error'
                ? 'var(--hc-on-error-bg)'
                : 'var(--hc-on-success-bg)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
              {actionBanner.tone === 'error' ? (
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-xs font-bold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
          {actionBanner.temporaryPassword && (
            <div
              className="rounded-[10px] border px-3 py-2 flex flex-wrap items-center gap-2 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
              <span>One-time temporary password (share securely):</span>
              <code className="hc-font-mono font-bold select-all">
                {actionBanner.temporaryPassword}
              </code>
            </div>
          )}
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div
          className="rounded-[14px] border p-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Total Staff
          </p>
          <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
            {staffQuery.data?.meta.total ?? 0}
          </p>
        </div>
        <div
          className="rounded-[14px] border p-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Active Practitioners
          </p>
          <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-primary)' }}>
            {activePractitionersCount}
          </p>
        </div>
        <div
          className="rounded-[14px] border p-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Active Owners
          </p>
          <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
            {activeOwnerCount}
          </p>
        </div>
        <div
          className="rounded-[14px] border p-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Assigned Chairs
          </p>
          <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
            {assignedChairsCount}
          </p>
        </div>
      </section>

      {/* Filter Bar + Specialty Filter Pills */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--hc-on-muted)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, PRC #..."
                aria-label="Search clinic staff"
                className="w-full rounded-full border pl-9 pr-4 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRole)}
              className="rounded-full border px-3.5 py-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <option value="all">All Roles</option>
              {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {STAFF_ROLE_LABELS[roleKey]}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer" style={{ color: 'var(--hc-on-muted)' }}>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 rounded"
            />
            <span>Show inactive members</span>
          </label>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by specialty"
        >
          {specialtyPills.map((pill) => {
            const active = specialtyFilter === pill
            return (
              <button
                key={pill}
                type="button"
                aria-pressed={active}
                onClick={() => setSpecialtyFilter(pill)}
                className="rounded-full border px-3 py-1 text-xs font-bold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--hc-primary)' : 'var(--hc-surface-low)',
                  color: active ? 'var(--hc-on-primary)' : 'var(--hc-on-surface)',
                  borderColor: active ? 'var(--hc-primary)' : 'var(--hc-outline)',
                }}
              >
                {pill}
              </button>
            )
          })}
        </div>
      </div>

      {staffQuery.isError && (
        <div
          role="alert"
          className="rounded-[14px] border p-4 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          Unable to load clinic staff roster.
        </div>
      )}

      {/* Staff Cards Grid */}
      {staffQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-52 rounded-[16px] border animate-pulse"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            />
          ))}
        </div>
      ) : filteredStaff.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredStaff.map((member) => {
            const badge = getRoleBadgeStyle(member.role)
            const isLastActiveOwner =
              member.role === 'owner' && member.is_active && activeOwnerCount <= 1

            return (
              <article
                key={member.id}
                className="rounded-[16px] border p-5 flex flex-col justify-between gap-4"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  opacity: member.is_active ? 1 : 0.78,
                }}
              >
                <div className="space-y-3">
                  {/* Top row: Avatar + Name + status */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="relative shrink-0">
                        {member.avatar_url ? (
                          <img
                            src={member.avatar_url}
                            alt={member.user?.name ?? 'Staff avatar'}
                            className="h-12 w-12 rounded-full object-cover border"
                            style={{ borderColor: 'var(--hc-outline)' }}
                          />
                        ) : (
                          <div
                            className="flex h-12 w-12 items-center justify-center rounded-full text-xs font-bold"
                            style={{
                              backgroundColor: 'var(--hc-primary-container)',
                              color: 'var(--hc-on-primary-container)',
                            }}
                            aria-hidden="true"
                          >
                            {getInitials(member.user?.name)}
                          </div>
                        )}
                        <label
                          title="Upload practitioner photo (JPEG, PNG, WebP up to 2MB)"
                          className="absolute -bottom-1 -right-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border shadow-sm"
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-primary)',
                          }}
                        >
                          <Camera className="h-3 w-3" aria-hidden="true" />
                          <span className="sr-only">
                            Upload photo for {member.user?.name ?? 'staff member'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingMemberId === member.id}
                            onChange={(e) => {
                              const file = e.target.files?.[0]
                              if (file) {
                                setActionBanner(null)
                                avatarMutation.mutate({ membershipId: member.id, file })
                              }
                              e.target.value = ''
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            className="hc-font-display text-xl font-bold truncate"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {member.user?.name ?? 'Unknown Staff'}
                          </h3>
                          {isLastActiveOwner && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--hc-primary-container)',
                                color: 'var(--hc-on-primary-container)',
                              }}
                            >
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              Primary Owner
                            </span>
                          )}
                        </div>
                        <p className="text-xs truncate" style={{ color: 'var(--hc-on-muted)' }}>
                          {member.user?.email ?? '—'}
                          {member.user?.phone ? ` · ${member.user.phone}` : ''}
                        </p>
                        {uploadingMemberId === member.id && (
                          <p className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--hc-primary)' }}>
                            Uploading photo...
                          </p>
                        )}
                      </div>
                    </div>

                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0"
                      style={{
                        backgroundColor: member.is_active
                          ? 'var(--hc-success-bg)'
                          : 'var(--hc-surface-high)',
                        color: member.is_active
                          ? 'var(--hc-on-success-bg)'
                          : 'var(--hc-on-muted)',
                      }}
                    >
                      {member.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  {/* Practitioner Metadata Grid */}
                  <div
                    className="grid grid-cols-2 gap-2.5 rounded-[12px] border p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                        PRC License #
                      </p>
                      <p className="hc-font-mono font-semibold mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                        {member.prc_license_number ?? '—'}
                      </p>
                    </div>

                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                        Commission Rate
                      </p>
                      <p className="hc-font-mono font-bold mt-0.5" style={{ color: 'var(--hc-primary)' }}>
                        {isPractitionerRole(member.role)
                          ? formatCommissionRate(member.commission_rate_bps)
                          : 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                        Specialty
                      </p>
                      <p className="font-medium mt-0.5 truncate" style={{ color: 'var(--hc-on-surface)' }}>
                        {member.specialty ?? '—'}
                      </p>
                    </div>

                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                        Chair Assignment
                      </p>
                      <p className="font-medium mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                        {member.chair_assignment ?? 'Unassigned'}
                      </p>
                    </div>
                  </div>

                  {/* Availability Pills */}
                  <div className="space-y-1">
                    <p
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      Weekly Availability
                    </p>
                    {member.availability_json.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {member.availability_json.map((slot, idx) => (
                          <span
                            key={`${member.id}-${slot.day}-${idx}`}
                            className="rounded-full border px-2 py-0.5 text-[11px] hc-font-mono"
                            style={{
                              backgroundColor: 'var(--hc-surface-low)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          >
                            {slot.day} {slot.start}–{slot.end}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                        No recurring shifts configured
                      </p>
                    )}
                  </div>
                </div>

                {/* Footer Controls: Role Selector, Active Toggle, Edit Profile */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t"
                  style={{ borderColor: 'var(--hc-outline)' }}
                >
                  <select
                    aria-label={`Role for ${member.user?.name ?? 'staff member'}`}
                    value={member.role}
                    disabled={updateMutation.isPending}
                    onChange={(e) =>
                      handleQuickRoleChange(member, e.target.value as StaffRole)
                    }
                    className="rounded-full border px-3 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: badge.bg,
                      color: badge.fg,
                      borderColor: 'transparent',
                    }}
                  >
                    {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {STAFF_ROLE_LABELS[roleKey]}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      onClick={() => handleQuickToggleActive(member)}
                      className="hc-btn-secondary rounded-full px-3 py-1.5 text-xs font-bold"
                    >
                      {member.is_active ? 'Deactivate' : 'Reactivate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionBanner(null)
                        setEditingMember(member)
                      }}
                      className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      Edit Profile
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div
          className="rounded-[16px] border border-dashed p-8 text-center space-y-2"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <Users className="h-6 w-6 mx-auto" style={{ color: 'var(--hc-on-muted)' }} aria-hidden="true" />
          <p className="text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
            No staff members match the current filter
          </p>
        </div>
      )}

      {/* Modals */}
      <InviteStaffModal
        isOpen={inviteOpen}
        isPending={inviteMutation.isPending}
        onClose={() => setInviteOpen(false)}
        onSubmit={async (payload) => {
          await inviteMutation.mutateAsync(payload)
        }}
      />

      <EditStaffProfileModal
        key={editingMember?.id ?? 'closed'}
        member={editingMember}
        activeOwnerCount={activeOwnerCount}
        isPending={updateMutation.isPending}
        onClose={() => setEditingMember(null)}
        onSubmit={async (membershipId, payload) => {
          await updateMutation.mutateAsync({ membershipId, payload })
        }}
      />
    </div>
  )
}
