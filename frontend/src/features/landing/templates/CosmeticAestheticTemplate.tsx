import type { LandingTemplateProps } from '../components/types'
import { ClassicLandingTemplate } from './ClassicLandingTemplate'

/**
 * Temporary compiling wrapper for the `cosmetic_aesthetic` Zone 1 template.
 * Replaced by the dedicated Cosmetic & Aesthetic Dentistry template implementation.
 */
export function CosmeticAestheticTemplate(props: LandingTemplateProps) {
  return <ClassicLandingTemplate {...props} templateKey="cosmetic_aesthetic" />
}

export default CosmeticAestheticTemplate
