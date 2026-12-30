export const SECRET_TOKEN_PREFIXES = [
  'PC_PRIVATE_KEY_',
  'PC_AWS_KEY_',
  'PC_GITHUB_TOKEN_',
  'PC_STRIPE_KEY_',
  'PC_SLACK_TOKEN_',
  'PC_BEARER_',
  'PC_SECRET_',
  'PC_PASSWORD_',
];

export function classifyPlaceholder(token: string): 'secret' | 'personal' | 'custom' {
  for (const prefix of SECRET_TOKEN_PREFIXES) {
    if (token.startsWith(`[${prefix}`)) return 'secret';
  }
  if (token.startsWith('[PC_CUSTOM_')) return 'custom';
  return 'personal';
}
