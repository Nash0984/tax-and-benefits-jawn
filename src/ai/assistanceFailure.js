// Model assistance only explains. Any failure of it is recorded under one of these codes and never blocks an
// authoritative result or a human decision. Authorization failures are separate and still block.
export const PROVIDER_FAILURE_CODES = [
  'provider_unavailable', 'provider_request_aborted', 'provider_auth_failed',
  'provider_rate_limited', 'provider_service_error', 'provider_request_rejected',
  'invalid_provider_request', 'invalid_provider_response', 'invalid_provider_output',
  'provider_input_too_large', 'provider_response_too_large', 'unsupported_provider_task',
];

const RECORDED_ASSISTANCE_CODES = new Set(['rules_assistance_unavailable', 'rules_assistance_timeout',
  'invalid_rules_assistance', ...PROVIDER_FAILURE_CODES]);

// Unknown errors collapse to one code so no provider message or stack is stored.
export const recordedAssistanceCode = (error) => (RECORDED_ASSISTANCE_CODES.has(error?.code)
  ? error.code : 'rules_assistance_failed');
