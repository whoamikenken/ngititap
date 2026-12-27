import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import {
  ApiRequestError,
  fetchClinicStaff,
  inviteClinicStaff,
  updateClinicStaffMembership,
} from '../../lib/api'
import type { StaffMemberRecord, StaffRole } from '../../types/api'

interface StaffRosterPanelProps {
  token: string
  clinicSlug: string
  currentUserId: string
}

const STAFF_ROLE_OPTIONS: { value: StaffRole; label: string; hint: string }[] = [
  { value: 'owner', label: 'Owner', hint: 'Full clinic settings, staff roster, billing & clinical access' },
  { value: 'associate_dentist', label: 'Associate Dentist', hint: 'Clinical charting, treatment plans, patients & billing' },
  { value: 'hygienist', label: 'Hygienist', hint: 'Odontogram charting, schedule & patient records' },
  { value: 'receptionist', label: 'Receptionist', hint: 'Front desk scheduling, walk-ins & billing (no clinical SOAP notes)' },
]

function roleBadgeClasses(role: StaffRole): string {
  switch (role) {
    case 'owner':
      return 'bg-indigo-100 text-indigo-800'
    case 'associate_dentist':
      return 'bg-teal-100 text-teal-800'
    case 'hygienist':
      return 'bg-sky-100 text-sky-800'
    case 'receptionist':
    default:
      return 'bg-slate-200 text-slate-800'
  }
}

function formatRoleLabel(role: StaffRole): string {
  return STAFF_ROLE_OPTIONS.find((opt) => opt.value === role)?.label ?? role.replace('_', ' ')
}

export function StaffRosterPanel({
  token,
  clinicSlug,
  currentUserId,
}: StaffRosterPanelProps) {
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'staff'],
    queryFn: () => fetchClinicStaff(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
  })

  // Invite form state
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [invitePhone, setInvitePhone] = useState('')
  const [inviteRole, setInviteRole] = useState<StaffRole>('associate_dentist')
  const [invitePassword, setInvitePassword] = useState('')

  // Feedback state
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [issuedCredentials, setIssuedCredentials] = useState<{
    email: string
    password: string
    name: string
  } | null>(null)
  const [copiedPassword, setCopiedPassword] = useState(false)
  const [busyMembershipId, setBusyMembershipId] = useState<string | null>(null)

  const inviteMutation = useMutation({
    mutationFn: () =>
      inviteClinicStaff(token, clinicSlug, {
        name: inviteName.trim(),
        email: inviteEmail.trim(),
        role: inviteRole,
        phone: invitePhone.trim() || null,
        password: invitePassword.trim() || null,
      }),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      setCopiedPassword(false)
      if (res.temporary_password && res.staff.user) {
        setIssuedCredentials({
          name: res.staff.user.name,
          email: res.staff.user.email,
          password: res.temporary_password,
        })
      } else {
        setIssuedCredentials(null)
      }
      setInviteName('')
      setInviteEmail('')
      setInvitePhone('')
      setInvitePassword('')
      setInviteRole('associate_dentist')
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'staff'] })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'roster'] })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setErrorMsg(firstFieldErr ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to invite staff member.')
      }
    },
  })

  const updateMembershipMutation = useMutation({
    mutationFn: (vars: { membershipId: string; role?: StaffRole; is_active?: boolean }) => {
      setBusyMembershipId(vars.membershipId)
      return updateClinicStaffMembership(token, clinicSlug, vars.membershipId, {
        ...(vars.role !== undefined ? { role: vars.role } : {}),
        ...(vars.is_active !== undefined ? { is_active: vars.is_active } : {}),
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Updated ${res.staff.user?.name ?? 'staff member'} (${formatRoleLabel(res.staff.role)} · ${
          res.staff.is_active ? 'Active' : 'Inactive'
        }).`,
      )
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'staff'] })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'roster'] })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setErrorMsg(firstFieldErr ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to update staff membership.')
      }
    },
    onSettled: () => {
      setBusyMembershipId(null)
    },
  })

  function handleInviteSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setNotice(null)
    setErrorMsg(null)
    inviteMutation.mutate()
  }

  async function handleCopyPassword(password: string) {
    try {
      await navigator.clipboard.writeText(password)
      setCopiedPassword(true)
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  const staffList: StaffMemberRecord[] = data?.data ?? []
  const activeOwnerCount = data?.meta.active_owner_count ?? 0

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Total Staff Records</p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-slate-900">
            {data?.meta.total ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Active Staff</p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-emerald-700">
            {data?.meta.active_count ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Active Owners</p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-indigo-700">
            {data ? activeOwnerCount : '—'}
          </p>
        </div>
      </div>

      {/* Notices & One-time Credentials Banner */}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {issuedCredentials && (
        <div
          role="region"
          aria-label="Temporary staff credentials"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
            <KeyRound className="h-4 w-4 text-amber-700" aria-hidden="true" />
            Temporary Sign-In Credentials for {issuedCredentials.name}
          </div>
          <p className="text-xs text-amber-900">
            Share these credentials securely with the staff member. This temporary password is only
            displayed once.
          </p>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-white px-3.5 py-2.5 text-xs">
            <div>
              <span className="text-slate-500">Email:</span>{' '}
              <strong className="font-mono text-slate-900">{issuedCredentials.email}</strong>
            </div>
            <div>
              <span className="text-slate-500">Temporary Password:</span>{' '}
              <strong className="font-mono text-slate-900">{issuedCredentials.password}</strong>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyPassword(issuedCredentials.password)}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copiedPassword ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Password
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Invite Staff Form */}
      <form
        onSubmit={handleInviteSubmit}
        className="rounded-xl border border-slate-200 bg-slate-50/60 p-5 space-y-4"
      >
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <UserPlus className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Invite Staff Member
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Creates a new NgitiTap account (or links an existing user by email) and assigns their
            role in this clinic.
          </p>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="staff_invite_name" className="block text-xs font-semibold text-slate-700">
              Full Name <span className="text-red-600">*</span>
            </label>
            <input
              id="staff_invite_name"
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Dr. Carla Lim, DMD"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="staff_invite_email" className="block text-xs font-semibold text-slate-700">
              Email Address <span className="text-red-600">*</span>
            </label>
            <input
              id="staff_invite_email"
              type="email"
              required
              maxLength={255}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="dr.carla@clinic.test"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="staff_invite_role" className="block text-xs font-semibold text-slate-700">
              Clinic Role <span className="text-red-600">*</span>
            </label>
            <select
              id="staff_invite_role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as StaffRole)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {STAFF_ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              {STAFF_ROLE_OPTIONS.find((opt) => opt.value === inviteRole)?.hint}
            </p>
          </div>

          <div>
            <label htmlFor="staff_invite_phone" className="block text-xs font-semibold text-slate-700">
              Mobile Number (Optional, PH +63)
            </label>
            <input
              id="staff_invite_phone"
              type="tel"
              maxLength={30}
              value={invitePhone}
              onChange={(e) => setInvitePhone(e.target.value)}
              placeholder="09171234567"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-[1fr_auto] items-end">
          <div>
            <label
              htmlFor="staff_invite_password"
              className="block text-xs font-semibold text-slate-700"
            >
              Temporary Password (Optional)
            </label>
            <input
              id="staff_invite_password"
              type="password"
              minLength={8}
              maxLength={128}
              value={invitePassword}
              onChange={(e) => setInvitePassword(e.target.value)}
              placeholder="Leave blank to auto-generate a secure password"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={inviteMutation.isPending}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {inviteMutation.isPending ? 'Inviting…' : 'Send Staff Invite'}
          </button>
        </div>
      </form>

      {/* Staff Roster List */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Clinic Staff Roster</h2>
          <p className="flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            The last active owner is protected from demotion or deactivation.
          </p>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Loading clinic staff roster…
          </div>
        ) : isError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error instanceof Error ? error.message : 'Unable to load clinic staff roster.'}
          </div>
        ) : staffList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
            No staff members found.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
            {staffList.map((member) => {
              const isSelf = member.user_id === currentUserId
              const isLastActiveOwner =
                member.role === 'owner' && member.is_active && activeOwnerCount <= 1
              const isBusy = busyMembershipId === member.id

              return (
                <div
                  key={member.id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${
                    !member.is_active ? 'bg-slate-50/80 opacity-80' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {member.user?.name ?? 'Unknown User'}
                      </span>
                      {isSelf && (
                        <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white">
                          You
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${roleBadgeClasses(member.role)}`}
                      >
                        {formatRoleLabel(member.role)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          member.is_active
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {member.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 truncate">
                      {member.user?.email ?? '—'}
                      {member.user?.phone ? ` · ${member.user.phone}` : ''}
                    </p>
                    {isLastActiveOwner && (
                      <p className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Protected: last active clinic owner. Promote or invite another owner first to
                        change role or deactivate.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label htmlFor={`role_${member.id}`} className="sr-only">
                      Role for {member.user?.name ?? 'staff member'}
                    </label>
                    <select
                      id={`role_${member.id}`}
                      value={member.role}
                      disabled={isBusy || isLastActiveOwner}
                      title={
                        isLastActiveOwner
                          ? 'Cannot demote the last active owner in this clinic.'
                          : 'Change staff role'
                      }
                      onChange={(e) => {
                        const nextRole = e.target.value as StaffRole
                        if (nextRole !== member.role) {
                          updateMembershipMutation.mutate({
                            membershipId: member.id,
                            role: nextRole,
                          })
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      {STAFF_ROLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    {member.is_active ? (
                      <button
                        type="button"
                        disabled={isBusy || isLastActiveOwner}
                        title={
                          isLastActiveOwner
                            ? 'Cannot deactivate the last active owner in this clinic.'
                            : 'Deactivate staff membership'
                        }
                        onClick={() =>
                          updateMembershipMutation.mutate({
                            membershipId: member.id,
                            is_active: false,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                      >
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          updateMembershipMutation.mutate({
                            membershipId: member.id,
                            is_active: true,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Reactivate
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
