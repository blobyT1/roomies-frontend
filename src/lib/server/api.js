import axios from "axios";
import { error, fail, redirect } from "@sveltejs/kit";
import { API_BASE_URL_DEMO, API_BASE_URL_REAL } from "$app/env/private";
import { isEnvironment } from "./environments.js";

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

function backendUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) {
      return url.href.replace(/\/+$/, "");
    }
  } catch {
    // The selected environment has no usable backend URL.
  }
  return null;
}

export function createApiClient({ locals }, { acting = true } = {}) {
  const { accessToken, environment } = locals.session ?? {};
  if (!isEnvironment(environment) || typeof accessToken !== "string" || !accessToken.trim()) {
    redirect(303, "/?auth=expired");
  }

  const baseURL = backendUrl(environment === "DEMO" ? API_BASE_URL_DEMO : API_BASE_URL_REAL);
  if (!baseURL) error(503, "The backend for this Roomies environment is not configured.");
  const memberId = acting && environment === "REAL" ? locals.superAdminSelection?.memberId : undefined;

  return axios.create({
    baseURL,
    timeout: 10_000,
    allowAbsoluteUrls: false,
    maxRedirects: 0,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(memberId && { "X-Roomies-Acting-Member": memberId }),
    },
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
