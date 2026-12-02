import { fail } from "@sveltejs/kit";
import { apiActionFailure, apiErrorMessage, apiStatus, createApiClient } from "#lib/server/api.js";
import { isActiveMember, loadHouseholds, selectedHouseholdId } from "#lib/server/household-context.js";
import { keepPageInRange, requestedPage } from "#lib/server/list-pagination.js";
import { parseExpenseAmount } from "./amounts.js";
import { expenseFilters } from "./filters.js";

async function loadMembers(api, householdId) {
  const { data } = await api.get("/api/members", { params: { householdId } });
  return data.filter((member) => member.householdId === householdId)
    .map((member) => ({ id: member.id, name: member.name, active: isActiveMember(member) }));
}

async function loadShares(api, expenseId, memberIds) {
  const { data } = await api.get("/api/expense-shares", { params: { expenseId } });
  return data.filter((share) => share.expenseId === expenseId && memberIds.has(share.memberId));
}

function readText(formData, name) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function isValidDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function load(event) {
  const { url, locals } = event;
  const api = createApiClient(event);
  const requestedHouseholdId = selectedHouseholdId(event);
  const context = locals.householdContext;
  const requestedActingMemberId = url.searchParams.get("actingMemberId");
  const requestedFilter = url.searchParams.get("filter");
  const filter = expenseFilters.find(({ id }) => id === requestedFilter)?.id ?? "all";
  const result = {
    households: [], householdId: "", members: [], actingMemberId: context?.membership.memberId ?? "", expenses: [],
    filter, pagination: null, householdTotals: null, memberTotals: null, householdError: "", membersError: "", expensesError: "",
  };

  try {
    result.households = await loadHouseholds(api, context);
  } catch (error) {
    return { ...result, householdError: apiErrorMessage(error, "Could not load households. Please try again.") };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "This household is unavailable. Select another household." };
  }

  result.householdId = requestedHouseholdId;
  try {
    result.members = await loadMembers(api, result.householdId);
  } catch (error) {
    return { ...result, membersError: apiErrorMessage(error, "Could not load household members. Please try again.") };
  }

  const memberIds = new Set(result.members.map(({ id }) => id));
  if (!context && memberIds.has(requestedActingMemberId)) result.actingMemberId = requestedActingMemberId;

  let expensePage;
  try {
    const response = await api.get("/api/expenses/paged", {
      params: {
        householdId: result.householdId,
        actingMemberId: context ? undefined : result.actingMemberId || undefined,
        filter,
        pageNumber: requestedPage(url),
      },
    });
    expensePage = response.data;
  } catch (error) {
    return { ...result, expensesError: apiErrorMessage(error, "Could not load expenses for this household. Please try again.") };
  }

  const { page, householdTotals, memberTotals } = expensePage;
  const pagination = { number: page.number, totalPages: page.totalPages };
  keepPageInRange(url, pagination);
  result.pagination = pagination;
  result.householdTotals = householdTotals;
  result.memberTotals = memberTotals;
  result.expenses = page.content
    .filter(({ expense }) => memberIds.has(expense.createdByMemberId))
    .map(({ expense, shares }) => {
      const householdShares = shares.filter((share) => share.expenseId === expense.id && memberIds.has(share.memberId));
      const visibleShares = householdShares.filter((share) => {
        if (filter === "my-debts") return share.status === "OPEN" && share.memberId === result.actingMemberId;
        if (filter === "owed-to-me") return share.status === "OPEN" && share.memberId !== result.actingMemberId;
        return true;
      });
      return { ...expense, shares: visibleShares };
    });
  return result;
}

export const actions = {
  createExpense: async (event) => {
    const { request, locals } = event;
    const api = createApiClient(event);
    const householdId = selectedHouseholdId(event);
    const membership = locals.householdContext?.membership;
    const formData = await request.formData();
    const memberIds = formData.getAll("memberIds").map((value) => typeof value === "string" ? value : "");
    const values = {
      title: readText(formData, "title"),
      amount: readText(formData, "amount"),
      date: readText(formData, "date"),
      deadline: readText(formData, "deadline"),
      notes: readText(formData, "notes"),
      createdByMemberId: membership?.memberId ?? readText(formData, "createdByMemberId"),
      memberIds,
    };
    const context = { householdId, values };
    if (!householdId?.trim()) return fail(400, { ...context, error: "Select a household before adding an expense." });
    if (!values.title) return fail(400, { ...context, error: "Enter an expense title." });
    const parsed = parseExpenseAmount(values.amount);
    if (!parsed) return fail(400, { ...context, error: "Enter a positive CHF amount with up to two decimal places that can be split in cents." });
    if (!isValidDate(values.date) || (values.deadline && !isValidDate(values.deadline))) {
      return fail(400, { ...context, error: "Enter a valid expense date and, if provided, a valid deadline." });
    }
    if (!values.createdByMemberId) return fail(400, { ...context, error: "Select who recorded the expense." });
    if (!memberIds.length) return fail(400, { ...context, error: "Select at least one participant." });
    if (new Set(memberIds).size !== memberIds.length) {
      return fail(400, { ...context, error: "Select each participant only once." });
    }

    try {
      const members = await loadMembers(api, householdId);
      const householdMemberIds = new Set(members.filter(({ active }) => !membership || active).map(({ id }) => id));
      if (![values.createdByMemberId, ...memberIds].every((id) => householdMemberIds.has(id))) {
        return fail(400, { ...context, error: membership ? "Choose active participants from the selected household." : "Choose a recorder and participants from the selected household." });
      }

      await api.post("/api/expenses", {
        title: values.title,
        amount: parsed.amount,
        date: values.date,
        deadline: values.deadline || undefined,
        notes: values.notes || undefined,
        createdByMemberId: values.createdByMemberId,
        memberIds,
      });
      return { householdId, success: "Expense added." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) return fail(400, { ...context, error: "Check the expense amount and participant selection." });
      if (status === 404) return fail(404, { ...context, error: "A selected member is no longer available. Refresh the list and try again." });
      return apiActionFailure(error, context, "Could not add the expense. Refresh the list before trying again.");
    }
  },

  confirmPayment: async (event) => {
    const { request, url, locals } = event;
    const api = createApiClient(event);
    const householdId = selectedHouseholdId(event);
    const membership = locals.householdContext?.membership;
    const memberId = membership?.memberId ?? url.searchParams.get("actingMemberId");
    const formData = await request.formData();
    const expenseId = readText(formData, "expenseId");
    const shareId = readText(formData, "shareId");
    if (!householdId?.trim() || !memberId?.trim() || !expenseId || !shareId) {
      return fail(400, { householdId, error: "Select a household, an acting member and an expense share." });
    }

    const unavailable = "This expense share is unavailable in the selected household.";
    const unavailablePayment = "Only the assigned member can confirm an open share. Refresh the list to see its current status.";
    try {
      const members = await loadMembers(api, householdId);
      const memberIds = new Set(members.map(({ id }) => id));
      if (!memberIds.has(memberId)) return fail(404, { householdId, error: unavailable });

      const { data: expense } = await api.get(`/api/expenses/${encodeURIComponent(expenseId)}`);
      if (!memberIds.has(expense.createdByMemberId)) return fail(404, { householdId, error: unavailable });

      const shares = await loadShares(api, expenseId, memberIds);
      const share = shares.find(({ id }) => id === shareId);
      if (!share) return fail(404, { householdId, error: unavailable });
      if (membership && share.memberId !== memberId) {
        return fail(403, { householdId, error: "You can only confirm payment for your own share." });
      }
      if (share.memberId !== memberId || share.status !== "OPEN") {
        return fail(400, { householdId, error: unavailablePayment });
      }

      await api.put(`/api/expense-shares/${encodeURIComponent(shareId)}/pay`, { memberId });
      return { householdId, success: "Payment confirmed." };
    } catch (error) {
      const status = apiStatus(error);
      if (status === 400) return fail(400, { householdId, error: unavailablePayment });
      if (status === 404) return fail(404, { householdId, error: unavailable });
      return apiActionFailure(error, { householdId }, "Could not confirm the payment. Refresh the list before trying again.");
    }
  },
};
