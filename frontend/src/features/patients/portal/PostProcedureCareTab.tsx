import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Pill,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { SkeletonBlock } from '../../../components/SkeletonBlock'
import {
  type PatientCarePacketRecord,
  acknowledgePatientCarePacket,
  fetchPatientPortalCarePackets,
  formatDateTimeShort,
} from './types'

interface PostProcedureCareTabProps {
  token: string
  clinicSlug: string
  clinicName: string
  onBack?: () => void
}

function formatDateOnly(iso: string | null): string {
  if (!iso) return '—'
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return parsed.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function resolvePrescriberName(packet: PatientCarePacketRecord): string {
  const directName = packet.dentist?.name ?? packet.dentist_name ?? packet.prescribed_by_name
  if (directName) {
    const prc = packet.dentist?.prc_license_number
    return prc ? `${directName} (${prc})` : directName
  }
  return 'Clinic Dental Team'
}

export function PostProcedureCareTab({
  token,
  clinicSlug,
  clinicName,
  onBack,
}: PostProcedureCareTabProps) {
  const queryClient = useQueryClient()
  const [selectedPacketId, setSelectedPacketId] = useState<string | null>(null)
  const [ackError, setAckError] = useState<string | null>(null)
  const [ackSuccess, setAckSuccess] = useState<string | null>(null)

  const queryKey = ['clinic', clinicSlug, 'patient', 'me', 'care-packets'] as const

  const { data, isLoading, isError, error } = useQuery({
    queryKey,
    queryFn: () => fetchPatientPortalCarePackets(token, clinicSlug),
  })

  const acknowledgeMutation = useMutation({
    mutationFn: (packetId: string) => acknowledgePatientCarePacket(token, clinicSlug, packetId),
    onMutate: () => {
      setAckError(null)
      setAckSuccess(null)
    },
    onSuccess: (res) => {
      setAckSuccess(res.message || 'Post-procedure care instructions acknowledged.')
      void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'notifications'] })
    },
    onError: (err) => {
      setAckError(
        err instanceof Error ? err.message : 'Unable to record acknowledgement right now.',
      )
    },
  })

  const packets = data?.data ?? []
  const activePacket =
    packets.find((packet) => packet.id === selectedPacketId) ?? packets[0] ?? null

  if (isLoading) {
    return (
      <SkeletonBlock
        variant="cards"
        count={2}
        gridClassName="grid-cols-1 gap-4 lg:grid-cols-2"
        label="Loading your post-procedure care and e-prescriptions…"
      />
    )
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-2xl p-4 text-sm"
        style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
      >
        {error instanceof Error
          ? error.message
          : 'Unable to load post-procedure care instructions.'}
      </div>
    )
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Contextual Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Treatment History"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h2
              className="hc-font-display text-xl font-semibold tracking-tight sm:text-2xl"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Post-Procedure Care &amp; Rx
            </h2>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Active recovery guidelines &amp; e-prescriptions from {clinicName}
            </p>
          </div>
        </div>

        {packets.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Care Packets">
            {packets.map((packet) => {
              const isSelected = activePacket?.id === packet.id
              return (
                <button
                  key={packet.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setSelectedPacketId(packet.id)
                    setAckError(null)
                    setAckSuccess(null)
                  }}
                  className="rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--hc-primary-container)'
                      : 'var(--hc-surface-low)',
                    borderColor: isSelected ? 'var(--hc-primary)' : 'var(--hc-outline)',
                    color: isSelected
                      ? 'var(--hc-on-primary-container)'
                      : 'var(--hc-on-surface)',
                  }}
                >
                  {packet.procedure_title}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {ackSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{ackSuccess}</span>
        </div>
      )}

      {ackError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{ackError}</span>
        </div>
      )}

      {!activePacket ? (
        <div className="hc-card p-6 text-center space-y-2">
          <ClipboardCheck
            className="mx-auto h-8 w-8 opacity-60"
            style={{ color: 'var(--hc-primary)' }}
            aria-hidden="true"
          />
          <p className="text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
            No post-procedure care packets yet
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            When your dentist issues post-op care instructions or an e-prescription after a visit,
            it will appear here for easy reference.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active Procedure Header Card */}
          <section
            aria-label="Active Care Plan"
            className="rounded-2xl border p-4 sm:p-5 space-y-2"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-primary)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: activePacket.acknowledged_at
                      ? 'var(--hc-success-bg)'
                      : 'var(--hc-primary-container)',
                    color: activePacket.acknowledged_at
                      ? 'var(--hc-on-success-bg)'
                      : 'var(--hc-on-primary-container)',
                  }}
                >
                  {activePacket.acknowledged_at ? 'Acknowledged' : 'Active Post-Op'}
                </span>
                {activePacket.tooth_fdi !== null && (
                  <span
                    className="hc-font-mono rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                    style={{
                      backgroundColor: 'var(--hc-surface-mid)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    FDI #{activePacket.tooth_fdi}
                  </span>
                )}
              </div>

              <span
                className="hc-font-mono text-xs font-semibold tabular-nums"
                style={{ color: 'var(--hc-primary)' }}
              >
                {formatDateOnly(activePacket.created_at)}
              </span>
            </div>

            <h3
              className="hc-font-display text-lg font-bold sm:text-xl"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {activePacket.procedure_title}
            </h3>

            <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Prescribed by {resolvePrescriberName(activePacket)}
              {activePacket.notes ? ` · ${activePacket.notes}` : ''}
            </p>
          </section>

          {/* Desktop 2-col / Mobile 1-col Grid for Rx + Care Checklist */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Prescribed Medications (Rx) */}
            <section
              aria-label="Prescribed Medications"
              className="hc-card p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className="hc-font-display flex items-center gap-2 text-lg font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  <Pill
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--hc-primary)' }}
                    aria-hidden="true"
                  />
                  <span>Prescribed Medications</span>
                </h3>
                <span
                  className="hc-font-mono text-xs font-medium tabular-nums"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  Rx #{activePacket.id.slice(0, 8).toUpperCase()}
                </span>
              </div>

              {(() => {
                const meds = activePacket.medications_json ?? activePacket.medications ?? []
                if (meds.length === 0) {
                  return (
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      No medications prescribed for this procedure.
                    </p>
                  )
                }

                return (
                  <div className="space-y-2.5">
                    {meds.map((med, index) => (
                      <article
                        key={`${med.name}-${index}`}
                        className="rounded-xl border p-3.5 space-y-1.5"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          borderColor: 'var(--hc-outline)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p
                              className="text-sm font-bold leading-snug"
                              style={{ color: 'var(--hc-on-surface)' }}
                            >
                              {med.name}
                            </p>
                            <p
                              className="mt-0.5 text-xs leading-relaxed"
                              style={{ color: 'var(--hc-on-muted)' }}
                            >
                              {med.frequency}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {med.dosage && (
                              <span
                                className="hc-font-mono rounded px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                                style={{
                                  backgroundColor: 'var(--hc-primary-container)',
                                  color: 'var(--hc-on-primary-container)',
                                }}
                              >
                                {med.dosage}
                              </span>
                            )}
                            {med.duration && (
                              <span
                                className="hc-font-mono rounded px-2 py-0.5 text-[11px] font-medium tabular-nums"
                                style={{
                                  backgroundColor: 'var(--hc-surface-mid)',
                                  color: 'var(--hc-on-surface)',
                                }}
                              >
                                {med.duration}
                              </span>
                            )}
                          </div>
                        </div>

                        {med.notes && (
                          <p
                            className="text-xs leading-relaxed"
                            style={{ color: 'var(--hc-on-muted)' }}
                          >
                            {med.notes}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )
              })()}
            </section>

            {/* Post-Care Checklist */}
            <section aria-label="Post-Care Checklist" className="hc-card p-4 sm:p-5 space-y-3">
              <h3
                className="hc-font-display text-lg font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Post-Care Checklist
              </h3>

              {(() => {
                const instructions =
                  activePacket.care_instructions_json ?? activePacket.care_instructions ?? []
                if (instructions.length === 0) {
                  return (
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      Follow standard oral hygiene guidelines and contact the clinic if discomfort
                      persists.
                    </p>
                  )
                }

                return (
                  <div className="space-y-2.5">
                    {instructions.map((item, index) => {
                      const isWarning = Boolean(item.is_warning)
                      return (
                        <div
                          key={`${item.title}-${index}`}
                          className="flex items-start gap-2.5 rounded-xl p-3.5"
                          style={{
                            backgroundColor: isWarning
                              ? 'var(--hc-warning-bg)'
                              : 'var(--hc-success-bg)',
                            color: isWarning
                              ? 'var(--hc-on-warning-bg)'
                              : 'var(--hc-on-success-bg)',
                          }}
                        >
                          {isWarning ? (
                            <AlertTriangle
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <CheckCircle2
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-bold leading-snug">{item.title}</p>
                            <p className="text-xs leading-relaxed opacity-95">{item.detail}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </section>
          </div>

          {/* Clinic Follow-Up & Acknowledgement CTA */}
          <section
            aria-label="Care Acknowledgement"
            className="hc-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                Confirm you reviewed your care &amp; Rx plan
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Experiencing severe pain, swelling, or a loose restoration? Contact {clinicName}{' '}
                immediately.
              </p>
            </div>

            {activePacket.acknowledged_at ? (
              <div
                data-testid="care-packet-acknowledged-badge"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--hc-success-bg)',
                  color: 'var(--hc-on-success-bg)',
                }}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Acknowledged ·{' '}
                  <span className="hc-font-mono">
                    {formatDateTimeShort(activePacket.acknowledged_at)}
                  </span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={acknowledgeMutation.isPending}
                onClick={() => acknowledgeMutation.mutate(activePacket.id)}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--hc-primary)',
                  color: 'var(--hc-on-primary)',
                }}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{acknowledgeMutation.isPending ? 'Confirming…' : 'I Understand'}</span>
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
