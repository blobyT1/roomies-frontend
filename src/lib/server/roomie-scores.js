const zurichMonth = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Zurich", year: "numeric", month: "2-digit",
});

export function currentScoreMonth() {
  return zurichMonth.format(new Date());
}

export function isScoreMonth(value) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function previousScoreMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return monthNumber === 1 ? `${year - 1}-12` : `${year}-${String(monthNumber - 1).padStart(2, "0")}`;
}

export async function loadRoomieScores(api, householdId, month) {
  const { data } = await api.get("/api/roomie-scores", { params: { householdId, month } });
  return data.filter((entry) => entry.householdId === householdId && entry.month === month);
}

export async function loadScoreBreakdown(api, householdId, month, memberId, demo) {
  const { data } = await api.get("/api/roomie-scores/breakdown", {
    params: { householdId, month, ...(demo ? { memberId } : {}) },
  });
  if (data?.householdId !== householdId || data.memberId !== memberId || data.month !== month || !Array.isArray(data.entries)) {
    throw new Error("The score breakdown did not match the selected context.");
  }
  return data;
}
