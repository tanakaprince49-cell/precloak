export const SECRET_TOKEN_PREFIXES = [
  'DV_PRIVATE_KEY_',
  'DV_AWS_KEY_',
  'DV_GITHUB_TOKEN_',
  'DV_STRIPE_KEY_',
  'DV_SLACK_TOKEN_',
  'DV_BEARER_',
  'DV_SECRET_',
  'DV_PASSWORD_',
];

export function classifyPlaceholder(token: string): 'secret' | 'personal' | 'custom' {
  for (const prefix of SECRET_TOKEN_PREFIXES) {
    if (token.startsWith(`[${prefix}`)) return 'secret';
  }
  if (token.startsWith('[DV_CUSTOM_')) return 'custom';
  return 'personal';
}
