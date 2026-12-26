import { useQuery } from '@tanstack/react-query'
import { ClipboardList, FileText, Lock } from 'lucide-react'
import { useState } from 'react'
import { fetchPatients } from '../../lib/api'
import type { ClinicRole, PatientRecord } from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import { canAccessClinicalSoapNotes } from './clinicalRbac'
import { SoapNotesPanel } from './SoapNotesPanel'
import { TreatmentPlansPanel } from './TreatmentPlansPanel'

interface ClinicalWorkspaceViewProps {
  token: string
  clinicSlug: string
  role: ClinicRole
  initialPatientId?: string | null
  onSelectPatient?: (patientId: string) => void
}

type ClinicalSectionTab = 'plans' | 'soap'

export function ClinicalWorkspaceView({
  token,
  clinicSlug,
  role,
  initialPatientId = null,
  onSelectPatient,
}: ClinicalWorkspaceViewProps) {
  const [localSelectedPatientId, setLocalSelectedPatientId] = useState<string | null>(null)
  const [sectionTab, setSectionTab] = useState<ClinicalSectionTab>('plans')
  const canViewSoap = canAccessClinicalSoapNotes(role)

  const { data: patientsData, isLoading: patientsLoading } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'clinical-picker'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const patients = patientsData?.data ?? []
  const resolvedPatientId = initialPatientId ?? localSelectedPatientId
  const selectedPatient: PatientRecord | null =
    patients.find((p) => p.id === resolvedPatientId) ?? patients[0] ?? null

  function handleSelectPatient(patientId: string) {
    setLocalSelectedPatientId(patientId)
    onSelectPatient?.(patientId)
  }

  return (
    <div className="mt-5 space-y-5">
      {/* Patient Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="clinical_patient_picker" className="text-xs font-semibold text-slate-700">
            Patient Chart:
          </label>
          <select
            id="clinical_patient_picker"
            disabled={patientsLoading || patients.length === 0}
            value={selectedPatient?.id ?? ''}
            onChange={(e) => handleSelectPatient(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900"
          >
            {patients.length === 0 ? (
              <option value="">No active patients</option>
            ) : (
              patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.last_name}, {p.first_name} ({p.phone})
                </option>
              ))
            )}
          </select>
        </div>

        {/* Sub-tab Switcher */}
        <div
          role="tablist"
          aria-label="Clinical chart sections"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'plans'}
            onClick={() => setSectionTab('plans')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              sectionTab === 'plans'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            Treatment Plans
          </button>

          {canViewSoap ? (
            <button
              type="button"
              role="tab"
              aria-selected={sectionTab === 'soap'}
              onClick={() => setSectionTab('soap')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                sectionTab === 'soap'
                  ? 'bg-indigo-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Private SOAP Notes
            </button>
          ) : (
            <span
              title="Private clinical SOAP notes are restricted to dentists and hygienists"
              className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium text-slate-400 cursor-not-allowed"
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              SOAP Notes (Clinical Only)
            </span>
          )}
        </div>
      </div>

      {selectedPatient ? (
        <>
          <AllergyAlertBanner allergies={selectedPatient.life_threatening_allergies} />

          {sectionTab === 'plans' || !canViewSoap ? (
            <TreatmentPlansPanel
              token={token}
              clinicSlug={clinicSlug}
              patientId={selectedPatient.id}
              role={role}
            />
          ) : (
            <SoapNotesPanel
              token={token}
              clinicSlug={clinicSlug}
              patientId={selectedPatient.id}
              role={role}
            />
          )}
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          {patientsLoading
            ? 'Loading patients…'
            : 'Create or select an active patient to manage treatment plans and clinical SOAP notes.'}
        </div>
      )}
    </div>
  )
}
