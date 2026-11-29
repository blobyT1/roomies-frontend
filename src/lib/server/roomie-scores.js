const zurichMonth = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Zurich", year: "numeric", month: "2-digit",
});

export function currentScoreMonth() {
  return zurichMonth.format(new Date());
}

export function isScoreMonth(value) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export async function loadRoomieScores(api, householdId, month) {
  const { data } = await api.get("/api/roomie-scores", { params: { householdId, month } });
  return data.filter((entry) => entry.householdId === householdId && entry.month === month);
}
