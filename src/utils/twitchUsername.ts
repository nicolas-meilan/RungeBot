const TWITCH_USERNAME_PATTERN = /^[a-z0-9_]{1,25}$/;

export const normalizeTwitchUsername = (value: string): string | undefined => {
  const username = value.trim().replace(/^@/, '').toLowerCase();
  return TWITCH_USERNAME_PATTERN.test(username) ? username : undefined;
};
