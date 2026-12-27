import type { LandingTemplateProps } from '../components/types'
import { ClassicLandingTemplate } from './ClassicLandingTemplate'

/**
 * Temporary compiling wrapper for the `pediatric_care` Zone 1 template.
 * Replaced by the dedicated Pediatric Dental Care template implementation.
 */
export function PediatricCareTemplate(props: LandingTemplateProps) {
  return <ClassicLandingTemplate {...props} templateKey="pediatric_care" />
}

export default PediatricCareTemplate
