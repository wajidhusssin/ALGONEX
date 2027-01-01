/** Source-to-strategy extraction can make outbound requests for public YouTube captions. */
export function isOwnerSourceExtractionRole(role: unknown): role is 'OWNER' {
  return role === 'OWNER';
}
