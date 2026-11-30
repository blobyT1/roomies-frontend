import { apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { loadAssignedChores } from "#lib/server/assigned-chores.js";
import { loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { currentScoreMonth, loadRoomieScores, previousScoreMonth } from "#lib/server/roomie-scores.js";

const expenseDetailsUnavailable = "Ausgabendetails derzeit nicht verfügbar";

function compareDeadlines(first, second) {
  if (!first.deadline) return second.deadline ? 1 : 0;
  if (!second.deadline) return -1;
  return first.deadline.localeCompare(second.deadline);
}

async function loadDashboardScore(api, householdId, month, memberId) {
  const scores = await loadRoomieScores(api, householdId, month);
  const score = scores.find((entry) => entry.memberId === memberId)
    ?? { chorePoints: 0, shoppingPoints: 0, reliabilityPoints: 0, totalScore: 0 };
  if (score.totalScore !== 0) return { score, previousMonth: "", previousScore: null };

  const previousMonth = previousScoreMonth(month);
  try {
    const previousScores = await loadRoomieScores(api, householdId, previousMonth);
    const previousScore = previousScores.find((entry) => entry.memberId === memberId)?.totalScore ?? 0;
    return { score, previousMonth, previousScore };
  } catch {
    return { score, previousMonth, previousScore: null };
  }
}

async function loadOpenShoppingItems(api, householdId) {
  const { data } = await api.get("/api/shopping-items", { params: { householdId, status: "OPEN" } });
  return data.filter((item) => item.householdId === householdId && item.status === "OPEN")
    .map(({ id, name, quantity }) => ({ id, name, quantity }));
}

async function loadOpenPayments(api, memberId, householdMemberIds) {
  const { data } = await api.get("/api/expense-shares", { params: { memberId } });
  const shares = data.filter((share) => share.memberId === memberId && share.status === "OPEN");
  const expenseIds = [...new Set(shares.map(({ expenseId }) => expenseId))];
  const expenses = new Map(await Promise.all(expenseIds.map(async (expenseId) => {
    try {
      const { data: expense } = await api.get(`/api/expenses/${encodeURIComponent(expenseId)}`);
      if (expense.id === expenseId && householdMemberIds.has(expense.createdByMemberId)) {
        return [expenseId, { title: expense.title, deadline: expense.deadline }];
      }
    } catch (error) {
      // The open share can still be shown when its expense details are unavailable.
      return [expenseId, { error: apiErrorMessage(error, expenseDetailsUnavailable, "de") }];
    }
    return [expenseId, null];
  })));

  return shares.map(({ id, expenseId, amountShare }) => {
    const expense = expenses.get(expenseId);
    const expenseError = expense ? expense.error : expenseDetailsUnavailable;
    return { id, amountShare, title: expense?.title, deadline: expense?.deadline, expenseError };
  }).sort(compareDeadlines);
}

const authMessages = new Map([
  ["cancelled", "Die Anmeldung wurde abgebrochen. Du kannst sie erneut starten."],
  ["invalid-callback", "Deine Anmeldung konnte nicht zugeordnet werden. Bitte starte sie erneut."],
  ["missing-code", "Die Anmeldung wurde nicht abgeschlossen. Bitte versuche es erneut."],
  ["exchange-failed", "Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es erneut."],
  ["configuration", "Die Anmeldung ist momentan nicht eingerichtet. Prüfe die Auth0-Konfiguration von Roomies."],
  ["unavailable", "Die Anmeldung ist zurzeit nicht verfügbar. Bitte versuche es später erneut."],
  ["logout-failed", "Du wurdest bei Roomies abgemeldet. Die Auth0-Abmeldung konnte nicht gestartet werden."],
]);

export async function load(event) {
  const { url, locals } = event;
  const requestedHouseholdId = selectedHouseholdId(event);
  const requestedMemberId = locals.householdContext?.membership.memberId ?? url.searchParams.get("memberId");
  const result = {
    households: [], householdId: "", members: [], memberId: "", chores: [], shoppingItems: [], payments: [],
    householdError: "", choreError: "", memberError: "", shoppingError: "", paymentError: "",
    roomieScore: null, scoreMonth: "", scoreError: "",
  };
  if (!locals.session) return { ...result, authMessage: authMessages.get(url.searchParams.get("auth")) };
  const api = createApiClient(event);

  try {
    result.households = await loadHouseholds(api, locals.householdContext);
  } catch (error) {
    if (locals.session.environment === "DEMO" && apiStatus(error) === 403) {
      return { ...result, householdError: "Dieses Auth0-Konto hat keinen Zugriff auf Roomies Demo. Melde dich mit dem freigegebenen Demo-Konto an." };
    }
    return { ...result, householdError: apiErrorMessage(error, "Die Haushalte konnten nicht geladen werden.", "de") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "Dieser Haushalt ist nicht verfügbar. Wähle einen anderen Haushalt." };
  }

  result.householdId = requestedHouseholdId;
  result.scoreMonth = currentScoreMonth();
  const [members, shoppingItems] = await Promise.allSettled([
    api.get("/api/members", { params: { householdId: result.householdId } }).then(({ data }) =>
      data.filter((member) => member.householdId === result.householdId)
        .map(({ id, name }) => ({ id, name }))),
    loadOpenShoppingItems(api, result.householdId),
  ]);

  if (shoppingItems.status === "fulfilled") result.shoppingItems = shoppingItems.value;
  else result.shoppingError = apiErrorMessage(shoppingItems.reason, "Die Einkaufsliste konnte nicht geladen werden.", "de");

  if (members.status === "rejected") {
    return { ...result, memberError: apiErrorMessage(members.reason, "Die Mitglieder konnten nicht geladen werden.", "de") };
  }
  result.members = members.value;

  if (!requestedMemberId) return result;
  const householdMemberIds = new Set(result.members.map(({ id }) => id));
  if (!householdMemberIds.has(requestedMemberId)) {
    return { ...result, memberError: "Dieses Mitglied gehört nicht zum ausgewählten Haushalt." };
  }

  result.memberId = requestedMemberId;
  const [chores, payments, score] = await Promise.allSettled([
    loadAssignedChores(api, result.householdId, result.memberId),
    loadOpenPayments(api, result.memberId, householdMemberIds),
    loadDashboardScore(api, result.householdId, result.scoreMonth, result.memberId),
  ]);

  if (chores.status === "fulfilled") result.chores = chores.value;
  else result.choreError = apiErrorMessage(chores.reason, "Deine Chores konnten nicht geladen werden.", "de");

  if (payments.status === "fulfilled") result.payments = payments.value;
  else result.paymentError = apiErrorMessage(payments.reason, "Deine offenen Zahlungen konnten nicht geladen werden.", "de");
  if (score.status === "fulfilled") result.roomieScore = score.value;
  else result.scoreError = apiErrorMessage(score.reason, "Dein Roomie Score konnte nicht geladen werden.", "de");

  return result;
}
