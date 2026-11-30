import { apiErrorMessage, createApiClient } from "#lib/server/api.js";
import { loadAssignedChores } from "#lib/server/assigned-chores.js";
import { loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { currentScoreMonth, isScoreMonth, loadRoomieScores, loadScoreBreakdown, previousScoreMonth } from "#lib/server/roomie-scores.js";

async function loadLeaderboard(api, result) {
  try {
    result.scores = await loadRoomieScores(api, result.householdId, result.scoreMonth);
  } catch (error) {
    result.scoreError = apiErrorMessage(error, "Die Rangliste konnte nicht geladen werden.", "de");
  }
}

async function loadPersonalScore(api, result, membership, requestedMemberId) {
  const demo = !membership;
  const { householdId, scoreMonth, currentMonth } = result;
  if (demo) {
    try {
      const { data } = await api.get("/api/members", { params: { householdId } });
      result.members = data.filter((member) => member.householdId === householdId)
        .map(({ id, name }) => ({ id, name }));
    } catch (error) {
      result.memberError = apiErrorMessage(error, "Die Mitglieder konnten nicht geladen werden.", "de");
      return;
    }
    if (requestedMemberId && !result.members.some(({ id }) => id === requestedMemberId)) {
      result.memberError = "Dieses Mitglied gehört nicht zum ausgewählten Haushalt.";
      return;
    }
  }

  result.memberId = membership?.memberId ?? requestedMemberId ?? "";
  if (!result.memberId || result.monthError) return;

  const [breakdown, chores] = await Promise.allSettled([
    loadScoreBreakdown(api, householdId, scoreMonth, result.memberId, demo),
    scoreMonth === currentMonth ? loadAssignedChores(api, householdId, result.memberId) : [],
  ]);
  if (chores.status === "fulfilled") result.nextDeadline = chores.value[0]?.deadline ?? "";
  if (breakdown.status === "rejected") {
    result.breakdownError = apiErrorMessage(breakdown.reason, "Die Punkteabrechnung konnte nicht geladen werden.", "de");
    return;
  }
  result.breakdown = breakdown.value;

  if (scoreMonth === currentMonth && breakdown.value.totalScore === 0) {
    result.previousMonth = previousScoreMonth(currentMonth);
    try {
      const previous = await loadScoreBreakdown(api, householdId, result.previousMonth, result.memberId, demo);
      result.previousScore = previous.totalScore;
    } catch {
      // The optional recap can be omitted while the current month remains available.
    }
  }
}

export async function load(event) {
  const api = createApiClient(event);
  const context = event.locals.householdContext;
  const requestedHouseholdId = selectedHouseholdId(event);
  const requestedMemberId = event.url.searchParams.get("memberId");
  const currentMonth = currentScoreMonth();
  const requestedMonth = event.url.searchParams.get("month") || currentMonth;
  const validMonth = isScoreMonth(requestedMonth) && requestedMonth <= currentMonth;
  const result = {
    households: [], householdId: "", members: [], memberId: "", householdError: "", memberError: "",
    scoreMonth: validMonth ? requestedMonth : currentMonth, currentMonth,
    monthError: validMonth ? "" : "Wähle einen gültigen Monat bis einschliesslich des aktuellen Monats.",
    scores: [], scoreError: "", breakdown: null, breakdownError: "", nextDeadline: "",
    previousMonth: "", previousScore: null,
  };

  try {
    result.households = await loadHouseholds(api, context);
  } catch (error) {
    result.householdError = apiErrorMessage(error, "Die Haushalte konnten nicht geladen werden.", "de");
    return result;
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    result.householdError = "Dieser Haushalt ist nicht verfügbar. Wähle einen anderen Haushalt.";
    return result;
  }

  result.householdId = requestedHouseholdId;
  await Promise.all([
    validMonth ? loadLeaderboard(api, result) : null,
    loadPersonalScore(api, result, context?.membership, requestedMemberId),
  ]);
  return result;
}
