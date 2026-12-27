import type { LandingTemplateProps } from '../components/types'
import { ClassicLandingTemplate } from './ClassicLandingTemplate'

/**
 * Temporary compiling wrapper for the `orthodontics_implants` Zone 1 template.
 * Replaced by the dedicated Orthodontics & Implants template implementation.
 */
export function OrthodonticsImplantsTemplate(props: LandingTemplateProps) {
  return <ClassicLandingTemplate {...props} templateKey="orthodontics_implants" />
}

export default OrthodonticsImplantsTemplate
