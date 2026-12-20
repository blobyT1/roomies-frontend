export function withAdminContext(url, context) {
  if (!context) return url;
  return `${url}${url.includes("?") ? "&" : "?"}adminContext=${encodeURIComponent(context)}`;
}
