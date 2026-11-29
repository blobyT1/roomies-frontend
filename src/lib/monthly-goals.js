export function monthlyGoalKey(environment, householdId, memberId) {
  return `roomies-monthly-goal:${JSON.stringify([environment, householdId, memberId])}`;
}

export function isGoalTarget(target) {
  return Number.isSafeInteger(target) && target > 0;
}

export function readMonthlyGoals(key) {
  try {
    const settings = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(settings)) {
      return settings.filter((entry) => typeof entry?.from === "string"
        && /^\d{4}-(0[1-9]|1[0-2])$/.test(entry.from) && isGoalTarget(entry.target))
        .sort((first, second) => first.from.localeCompare(second.from));
    }
  } catch {
    // Storage may be disabled or the saved preference may be invalid.
  }
  return [];
}

export function goalForMonth(settings, month) {
  return settings.findLast(({ from }) => from <= month)?.target ?? null;
}

export function updateMonthlyGoal(settings, month, target) {
  return [...settings.filter(({ from }) => from < month).slice(-1), { from: month, target }];
}
