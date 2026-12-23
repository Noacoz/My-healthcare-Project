/**
 * Clinical reads are releasable only after the audit writer confirms persistence.
 * Truthy values are deliberately insufficient; only the literal boolean true passes.
 */
export function canReleaseClinicalRead(auditRecorded) {
  return auditRecorded === true;
}
