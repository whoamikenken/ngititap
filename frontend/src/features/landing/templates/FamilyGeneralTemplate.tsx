import type { LandingTemplateProps } from '../components/types'
import { ClassicLandingTemplate } from './ClassicLandingTemplate'

/**
 * Temporary compiling wrapper for the `family_general` Zone 1 template.
 * Replaced by the dedicated Family & General Dentistry template implementation.
 */
export function FamilyGeneralTemplate(props: LandingTemplateProps) {
  return <ClassicLandingTemplate {...props} templateKey="family_general" />
}

export default FamilyGeneralTemplate
