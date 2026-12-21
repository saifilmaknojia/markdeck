/** Only absolute web and email destinations are clickable in either output. */
export function safeLink(destination: string): string | undefined {
  if (!/^(https?:\/\/|mailto:)/i.test(destination) || /[\u0000-\u0020\u007f]/.test(destination)) return
  try {
    const url = new URL(destination)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname) return url.href
    if (url.protocol === 'mailto:' && url.pathname) return url.href
  } catch { /* Leave malformed destinations as plain text. */ }
}
