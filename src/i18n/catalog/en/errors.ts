// Error-code guidance strings the frontend owns (backend error codes themselves are
// never localized). `errors.adminTokenRequired` mirrors util/adminGate's pinned copy.

export const errors = {
  'errors.adminTokenRequired':
    'Requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.',
} as const;

export type ErrorsMessages = typeof errors;
