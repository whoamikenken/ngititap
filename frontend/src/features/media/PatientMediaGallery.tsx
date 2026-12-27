import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ExternalLink,
  FileImage,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useRef, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  archivePatientFile,
  fetchPatientFiles,
  fetchPatientFileSignedUrl,
  uploadPatientFile,
} from '../../lib/api'
import type { ClinicRole, PatientFileCategory, PatientFileRecord } from '../../types/api'

interface PatientMediaGalleryProps {
  token: string
  clinicSlug: string
  patientId: string
  role: ClinicRole
  isPatientArchived: boolean
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
])

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024 // 15 MB

const CATEGORY_LABELS: Record<PatientFileCategory, string> = {
  intraoral_photo: 'Intraoral Photo',
  xray: 'X-Ray',
  scanned_chart: 'Scanned Chart',
  sealed_consent_pdf: 'Sealed Consent PDF',
}

const CATEGORY_BADGE_CLASSES: Record<PatientFileCategory, string> = {
  intraoral_photo: 'bg-sky-50 text-sky-800 ring-sky-200',
  xray: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  scanned_chart: 'bg-amber-50 text-amber-800 ring-amber-200',
  sealed_consent_pdf: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function PatientMediaGallery({
  token,
  clinicSlug,
  patientId,
  role,
  isPatientArchived,
}: PatientMediaGalleryProps) {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [categoryFilter, setCategoryFilter] = useState<PatientFileCategory | 'all'>('all')
  const [uploadCategory, setUploadCategory] = useState<PatientFileCategory>('intraoral_photo')
  const [uploadNotes, setUploadNotes] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [previewFile, setPreviewFile] = useState<PatientFileRecord | null>(null)
  const [openingFileId, setOpeningFileId] = useState<string | null>(null)

  const canArchive = role === 'owner' || role === 'associate_dentist'

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', patientId, 'files', categoryFilter],
    queryFn: () => fetchPatientFiles(token, clinicSlug, patientId, categoryFilter),
    staleTime: 60_000, // Refresh before 5-minute signed URL TTL lapses
  })

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!selectedFile) {
        throw new Error('Select a clinical image or PDF file to upload.')
      }
      return uploadPatientFile(token, clinicSlug, patientId, {
        file: selectedFile,
        category: uploadCategory,
        notes: uploadNotes,
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Uploaded ${res.file.original_filename} (SHA-256 ${res.file.sha256_hash.slice(0, 12)}…).`,
      )
      setSelectedFile(null)
      setUploadNotes('')
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patients', patientId, 'files'],
      })
    },
    onError: (err) => {
      setNotice(null)
      if (err instanceof ApiRequestError) {
        const firstFieldError = Object.values(err.errors).flat()[0]
        setErrorMsg(firstFieldError ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to upload clinical file.')
      }
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (fileId: string) => archivePatientFile(token, clinicSlug, patientId, fileId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      setPreviewFile(null)
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patients', patientId, 'files'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to archive file.')
    },
  })

  function validateAndStageFile(file: File | null) {
    setNotice(null)
    setErrorMsg(null)
    if (!file) {
      setSelectedFile(null)
      return
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setSelectedFile(null)
      setErrorMsg('Unsupported file format. Please select a JPEG, PNG, WebP image or PDF document.')
      return
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSelectedFile(null)
      setErrorMsg('File exceeds the 15 MB clinical upload limit.')
      return
    }
    setSelectedFile(file)
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
    if (isPatientArchived) return
    const dropped = e.dataTransfer.files?.[0] ?? null
    validateAndStageFile(dropped)
  }

  function handleUploadSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)
    if (!selectedFile) {
      setErrorMsg('Choose or drop a JPEG, PNG, WebP, or PDF file first.')
      return
    }
    uploadMutation.mutate()
  }

  async function handleOpenFreshSignedUrl(file: PatientFileRecord) {
    setErrorMsg(null)
    setOpeningFileId(file.id)
    try {
      const fresh = await fetchPatientFileSignedUrl(token, clinicSlug, patientId, file.id)
      window.open(fresh.signed_url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to mint a fresh signed URL for this file.',
      )
    } finally {
      setOpeningFileId(null)
    }
  }

  const files = data?.data ?? []

  return (
    <section
      aria-label="Clinical Media and Sealed Consent PDFs"
      className="space-y-4 border-t border-slate-200 pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            Private Clinical Media &amp; Sealed Consents
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Private S3/MinIO storage · 5-min signed URLs · Bypassed by Service Worker cache (`NetworkOnly`)
          </p>
        </div>

        <select
          aria-label="Filter clinical files by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as PatientFileCategory | 'all')}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="all">All Categories</option>
          <option value="intraoral_photo">Intraoral Photos</option>
          <option value="xray">X-Rays</option>
          <option value="scanned_chart">Scanned Charts</option>
          <option value="sealed_consent_pdf">Sealed Consent PDFs</option>
        </select>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* Drag & Drop Clinical Upload Dropzone */}
      {!isPatientArchived && (
        <form
          onSubmit={handleUploadSubmit}
          className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            aria-label="Upload clinical image or PDF dropzone"
            className={`cursor-pointer rounded-lg border-2 border-dashed p-4 text-center transition ${
              isDragging
                ? 'border-teal-600 bg-teal-50'
                : 'border-slate-300 bg-slate-50 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => validateAndStageFile(e.target.files?.[0] ?? null)}
            />
            <Upload className="mx-auto h-5 w-5 text-slate-500" aria-hidden="true" />
            {selectedFile ? (
              <div className="mt-1.5 space-y-0.5">
                <p className="text-xs font-semibold text-slate-900">{selectedFile.name}</p>
                <p className="text-[11px] text-slate-500">
                  {selectedFile.type} · {formatBytes(selectedFile.size)}
                </p>
              </div>
            ) : (
              <div className="mt-1.5 space-y-0.5">
                <p className="text-xs font-medium text-slate-700">
                  Drop an intraoral photo, X-ray, or scanned PDF here — or click to browse
                </p>
                <p className="text-[11px] text-slate-500">
                  JPEG, PNG, WebP, or PDF · Max 15 MB · SHA-256 integrity hashed on upload
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`upload_category_${patientId}`}
                className="block text-[11px] font-medium text-slate-700"
              >
                Document Category
              </label>
              <select
                id={`upload_category_${patientId}`}
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value as PatientFileCategory)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="intraoral_photo">Intraoral Photo</option>
                <option value="xray">X-Ray</option>
                <option value="scanned_chart">Scanned Chart</option>
                <option value="sealed_consent_pdf">Sealed Consent PDF</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={`upload_notes_${patientId}`}
                className="block text-[11px] font-medium text-slate-700"
              >
                Clinical Notes (optional)
              </label>
              <input
                id={`upload_notes_${patientId}`}
                type="text"
                placeholder="e.g. Tooth 16 pre-op occlusal view"
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            {selectedFile && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null)
                  if (fileInputRef.current) fileInputRef.current.value = ''
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={!selectedFile || uploadMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {uploadMutation.isPending ? 'Uploading…' : 'Upload to Private Vault'}
            </button>
          </div>
        </form>
      )}

      {/* Gallery Grid */}
      {isLoading ? (
        <SkeletonBlock
          variant="cards"
          count={2}
          gridClassName="grid-cols-1 gap-3 sm:grid-cols-2"
          label="Loading private clinical files..."
        />
      ) : isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error instanceof Error ? error.message : 'Unable to load clinical files.'}
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500">
          No clinical media or sealed consent PDFs found for this filter.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {files.map((file) => {
            const isImage = file.mime_type.startsWith('image/')
            const isSealedConsent = file.category === 'sealed_consent_pdf'
            return (
              <article
                key={file.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                {/* Thumbnail or PDF Preview Header */}
                {isImage ? (
                  <button
                    type="button"
                    onClick={() => setPreviewFile(file)}
                    className="group relative h-32 w-full bg-slate-100 overflow-hidden focus:outline-none focus:ring-2 focus:ring-inset focus:ring-teal-600"
                    title="Preview image"
                  >
                    <img
                      src={file.signed_url}
                      alt={file.original_filename}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  </button>
                ) : (
                  <div className="flex h-24 items-center justify-center bg-slate-50 border-b border-slate-100">
                    {isSealedConsent ? (
                      <div className="flex flex-col items-center gap-1 text-emerald-700">
                        <ShieldCheck className="h-7 w-7" aria-hidden="true" />
                        <span className="text-[10px] font-bold uppercase tracking-wide">
                          RA 10173 Sealed PDF
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-500">
                        <FileText className="h-7 w-7" aria-hidden="true" />
                        <span className="text-[10px] font-semibold uppercase">PDF Document</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className="text-xs font-semibold text-slate-900 truncate"
                        title={file.original_filename}
                      >
                        {file.original_filename}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${CATEGORY_BADGE_CLASSES[file.category]}`}
                      >
                        {CATEGORY_LABELS[file.category]}
                      </span>
                    </div>

                    {file.notes && (
                      <p className="text-[11px] text-slate-600 line-clamp-2">{file.notes}</p>
                    )}

                    <div className="text-[10px] text-slate-500 space-y-0.5 pt-1">
                      <p>
                        {formatBytes(file.size_bytes)} · {formatDate(file.created_at)}
                      </p>
                      <p className="font-mono truncate" title={`SHA-256: ${file.sha256_hash}`}>
                        SHA-256: {file.sha256_hash.slice(0, 16)}…
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      disabled={openingFileId === file.id}
                      onClick={() => handleOpenFreshSignedUrl(file)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 disabled:opacity-60"
                    >
                      {isImage ? (
                        <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {openingFileId === file.id ? 'Minting link…' : 'Open (5m URL)'}
                    </button>

                    {canArchive && (
                      <button
                        type="button"
                        disabled={archiveMutation.isPending}
                        onClick={() => archiveMutation.mutate(file.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-red-700 disabled:opacity-60"
                        title="Archive file (RA 9484 soft-delete; private object is retained)"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Image Preview Modal */}
      {previewFile && (
        <AccessibleModal
          isOpen={Boolean(previewFile)}
          onClose={() => setPreviewFile(null)}
          ariaLabel={`Preview ${previewFile.original_filename}`}
          overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="max-w-3xl w-full rounded-2xl bg-white p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {previewFile.original_filename}
                </h4>
                <p className="text-[11px] text-slate-500 font-mono">
                  SHA-256: {previewFile.sha256_hash}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setPreviewFile(null)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[70vh] overflow-auto rounded-xl bg-slate-100 flex items-center justify-center">
              <img
                src={previewFile.signed_url}
                alt={previewFile.original_filename}
                referrerPolicy="no-referrer"
                className="max-h-[68vh] w-auto object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">
                {CATEGORY_LABELS[previewFile.category]} · {formatBytes(previewFile.size_bytes)}
              </span>
              <button
                type="button"
                onClick={() => handleOpenFreshSignedUrl(previewFile)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Open Fresh Signed URL
              </button>
            </div>
          </div>
        </AccessibleModal>
      )}
    </section>
  )
}
