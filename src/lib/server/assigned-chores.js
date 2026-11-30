function compareDeadlines(first, second) {
  if (!first.deadline) return second.deadline ? 1 : 0;
  if (!second.deadline) return -1;
  return first.deadline.localeCompare(second.deadline);
}

export async function loadAssignedChores(api, householdId, memberId) {
  const { data } = await api.get("/api/chores", { params: { householdId, status: "ASSIGNED" } });
  return data.filter((chore) => chore.householdId === householdId
    && chore.status === "ASSIGNED" && chore.assignedMemberId === memberId)
    .map(({ id, title, deadline }) => ({ id, title, deadline }))
    .sort(compareDeadlines);
}
