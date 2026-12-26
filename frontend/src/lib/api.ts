import type {
  ApiErrorPayload,
  ClinicLandingResponse,
  LoginResponse,
  PatientRegistrationPayload,
  PatientRegistrationResponse,
} from '../types/api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiRequestError extends Error {
  status: number
  errors: Record<string, string[]>

  constructor(message: string, status: number, errors: Record<string, string[]> = {}) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.errors = errors
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  token?: string | null
  clinicSlug?: string | null
}

async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }
  if (options.clinicSlug) {
    headers['X-Clinic-Slug'] = options.clinicSlug
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    // Never store authenticated or clinical API responses in browser HTTP cache
    cache: 'no-store',
  })

  const data = (await response.json().catch(() => ({}))) as T & ApiErrorPayload

  if (!response.ok) {
    throw new ApiRequestError(
      data.message ?? `Request failed with status ${response.status}`,
      response.status,
      data.errors ?? {},
    )
  }

  return data
}

export function fetchClinicLanding(clinicSlug: string): Promise<ClinicLandingResponse> {
  return apiFetch<ClinicLandingResponse>(`/api/v1/clinics/${encodeURIComponent(clinicSlug)}/landing`, {
    clinicSlug,
  })
}

export function registerPatient(
  clinicSlug: string,
  payload: PatientRegistrationPayload,
): Promise<PatientRegistrationResponse> {
  return apiFetch<PatientRegistrationResponse>(
    `/api/v1/clinics/${encodeURIComponent(clinicSlug)}/patients/register`,
    {
      method: 'POST',
      body: payload,
      clinicSlug,
    },
  )
}

export function loginUser(email: string, password: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password, device_name: 'ngititap-web-pwa' },
  })
}

export function logoutUser(token: string): Promise<{ message: string }> {
  return apiFetch<{ message: string }>('/api/v1/auth/logout', {
    method: 'POST',
    token,
  })
}

export function updateClinicLandingConfig(
  token: string,
  clinicSlug: string,
  payload: Record<string, unknown>,
): Promise<{ message: string; landing: ClinicLandingResponse['landing'] }> {
  return apiFetch<{ message: string; landing: ClinicLandingResponse['landing'] }>(
    '/api/v1/clinic/landing-config',
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}
