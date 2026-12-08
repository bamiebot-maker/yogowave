export function formatCaption(post, maxLength = null) {
  const base = (post.text || '').trim();
  const tags = Array.isArray(post.hashtags) && post.hashtags.length > 0
    ? post.hashtags.map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ')
    : '';
  const combined = tags ? `${base}\n\n${tags}`.trim() : base;

  if (!maxLength || combined.length <= maxLength) {
    return combined;
  }
  return `${combined.slice(0, maxLength - 1).trimEnd()}…`;
}

export function getCredentialsStatus(env = process.env) {
  return {
    gemini: Boolean(env.GEMINI_API_KEY?.trim()),
    x: Boolean(
      env.X_API_KEY?.trim() &&
      env.X_API_SECRET?.trim() &&
      env.X_ACCESS_TOKEN?.trim() &&
      env.X_ACCESS_SECRET?.trim()
    ),
    facebook: Boolean(env.META_PAGE_ID?.trim() && env.META_PAGE_ACCESS_TOKEN?.trim()),
    instagram: Boolean(env.META_IG_USER_ID?.trim() && env.META_PAGE_ACCESS_TOKEN?.trim()),
    youtube: Boolean(
      env.YOUTUBE_CLIENT_ID?.trim() &&
      env.YOUTUBE_CLIENT_SECRET?.trim() &&
      env.YOUTUBE_REFRESH_TOKEN?.trim()
    ),
    github: Boolean(env.GITHUB_TOKEN?.trim()),
    drips: Boolean(env.DRIPS_HANDLE?.trim() || env.DRIPS_WALLET_ADDRESS?.trim())
  };
}
