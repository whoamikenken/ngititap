import type { AllowedClinicFont, ClinicLandingPayload, ClinicSummary } from '../../../types/api'

export interface LandingTemplateProps {
  clinic: ClinicSummary
  landing: ClinicLandingPayload
  primaryColor: string
  accentColor: string
  fontToken: AllowedClinicFont
  monogram: string
  signupPath: string
  loginPath: string
}

export interface LandingNavLink {
  label: string
  href: string
}

export interface LandingFaqItem {
  id: string
  question: string
  answer: string
}
