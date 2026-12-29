export type OrganizationRegistrationMode = 'true' | 'false' | 'bootstrap'

/**
 * Decides whether public organization registration is open.
 *
 * - `bootstrap` (default): only allowed while no organization exists yet, so a
 *   single-organization install can be created once and then locks down.
 * - `false`: always closed; owners invite counsellors instead.
 * - `true`: explicit legacy multi-organization signup (opt-in only).
 */
export function canRegisterOrganization(mode: OrganizationRegistrationMode, organizationExists: boolean): boolean {
  if (mode === 'true') return true
  if (mode === 'false') return false
  return !organizationExists
}
