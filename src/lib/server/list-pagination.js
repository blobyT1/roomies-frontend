import { redirect } from "@sveltejs/kit";

export function requestedPage(url) {
  const raw = url.searchParams.get("pageNumber");
  const number = Number(raw);
  return /^[1-9]\d*$/.test(raw ?? "") && number <= 2_147_483_647 ? number : 1;
}

export function keepPageInRange(url, { number, totalPages }) {
  const lastPage = Math.max(1, totalPages);
  if (number + 1 <= lastPage) return;

  // A purchase or payment can remove the last entry from a filtered page.
  const next = new URL(url);
  for (const key of next.searchParams.keys()) {
    if (key.startsWith("/")) next.searchParams.delete(key);
  }
  if (lastPage === 1) next.searchParams.delete("pageNumber");
  else next.searchParams.set("pageNumber", String(lastPage));
  redirect(303, next.pathname + next.search);
}
