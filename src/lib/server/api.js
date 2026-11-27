import axios from "axios";
import { fail, redirect } from "@sveltejs/kit";
import { API_BASE_URL } from "$app/env/private";

const accessMessages = {
  en: {
    401: "The API rejected your session. Log out and sign in again.",
    403: "You do not have permission to perform this request.",
  },
  de: {
    401: "Die API hat deine Sitzung abgelehnt. Melde dich ab und erneut an.",
    403: "Du hast keine Berechtigung für diese Anfrage.",
  },
};

export function createApiClient({ locals }) {
  const token = locals.session?.accessToken;
  if (typeof token !== "string" || !token.trim()) redirect(303, "/?auth=expired");

  return axios.create({
    baseURL: API_BASE_URL.replace(/\/+$/, ""),
    timeout: 10_000,
    allowAbsoluteUrls: false,
    maxRedirects: 0,
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function apiStatus(error) {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

export function apiErrorMessage(error, fallback, language = "en") {
  return accessMessages[language][apiStatus(error)] ?? fallback;
}

export function apiActionFailure(error, data, fallback) {
  const status = apiStatus(error);
  if (status === 401 || status === 403) return fail(status, { ...data, error: apiErrorMessage(error) });
  return fail(502, { ...data, error: fallback });
}
