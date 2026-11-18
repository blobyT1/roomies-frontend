import axios from "axios";
import { API_BASE_URL } from "$app/env/private";

const api = axios.create({
  baseURL: API_BASE_URL.replace(/\/+$/, ""),
  timeout: 10_000,
});

function indexGroups(data, statuses) {
  return new Map(data.map((group) => {
    if (!statuses.includes(group.id) || !Number.isSafeInteger(group.count) || group.count < 0) {
      throw new Error("Unexpected aggregation group");
    }
    return [group.id, group];
  }));
}

async function loadChoreOverview(householdId) {
  try {
    const { data } = await api.get("/api/chores/aggregation/status", { params: { householdId } });
    const groups = indexGroups(data, ["OPEN", "ASSIGNED", "DONE"]);
    const open = groups.get("OPEN")?.count ?? 0;
    const assigned = groups.get("ASSIGNED")?.count ?? 0;
    const done = groups.get("DONE")?.count ?? 0;
    return { choreCounts: { OPEN: open, ASSIGNED: assigned, DONE: done, total: open + assigned + done } };
  } catch {
    return { choreError: "Could not load the chore overview. Please try again." };
  }
}

async function loadMemberOverview(householdId, requestedMemberId) {
  let members;
  try {
    const { data } = await api.get("/api/members", { params: { householdId } });
    members = data.filter((member) => member.householdId === householdId)
      .map(({ id, name }) => ({ id, name }));
  } catch {
    return { memberError: "Could not load household members. Please try again." };
  }

  if (!requestedMemberId) return { members };
  if (!members.some(({ id }) => id === requestedMemberId)) {
    return { members, memberError: "This member is unavailable in the selected household." };
  }

  const memberId = requestedMemberId;
  try {
    const { data } = await api.get("/api/expense-shares/aggregation/payments", { params: { memberId } });
    const groups = indexGroups(data, ["OPEN", "PAID"]);
    const payments = {};

    for (const status of ["OPEN", "PAID"]) {
      const { count, totalAmount } = groups.get(status) ?? { count: 0, totalAmount: 0 };
      if (!Number.isFinite(totalAmount)) throw new Error("Unexpected payment total");
      payments[status] = { count, totalAmount };
    }

    return { members, memberId, payments };
  } catch {
    return { members, memberId, paymentError: "Could not load this member’s payment overview. Please try again." };
  }
}

export async function load({ url }) {
  const requestedHouseholdId = url.searchParams.get("householdId");
  const requestedMemberId = url.searchParams.get("memberId");
  const result = {
    households: [], householdId: "", members: [], memberId: "", choreCounts: null, payments: null,
    householdError: "", choreError: "", memberError: "", paymentError: "",
  };

  try {
    const { data } = await api.get("/api/households");
    result.households = data.map(({ id, name }) => ({ id, name }));
  } catch {
    return { ...result, householdError: "Could not load households. Please try again." };
  }

  if (!requestedHouseholdId || result.households.length === 0) return result;
  if (!result.households.some(({ id }) => id === requestedHouseholdId)) {
    return { ...result, householdError: "This household is unavailable. Select another household." };
  }

  const [choreOverview, memberOverview] = await Promise.all([
    loadChoreOverview(requestedHouseholdId),
    loadMemberOverview(requestedHouseholdId, requestedMemberId),
  ]);

  return { ...result, householdId: requestedHouseholdId, ...choreOverview, ...memberOverview };
}
