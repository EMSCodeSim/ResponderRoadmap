// Roster removal is reversible. Scope current work to the membership, leaving
// the original assignment, evidence and sign-offs intact for training history.
export const activeAssignee = { membership: { status: "ACTIVE" } } as const;
