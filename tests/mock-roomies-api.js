import { text } from "node:stream/consumers";

const householdId = "household-1";
const expenseId = "expense-1";
const household = { id: householdId, name: "Test Household", address: "Wiesenweg 1", place: "Winterthur" };
const members = [
  { id: "member-1", householdId, name: "Test Member", email: "test@example.test", role: "ADMIN" },
  { id: "member-2", householdId, name: "Second Member", email: "second@example.test", role: "MEMBER" },
];
const chores = [
  { id: "chore-1", householdId, title: "Take out recycling", points: 2, deadline: "2026-11-28", status: "OPEN" },
  { id: "chore-2", householdId, title: "Sweep the kitchen", points: 2, deadline: "2026-11-29", status: "ASSIGNED", assignedMemberId: "member-1", rotationId: "rotation-1" },
  { id: "chore-3", householdId, title: "Water the plants", points: 1, deadline: "2026-11-30", status: "ASSIGNED", assignedMemberId: "member-2" },
  ...["Tidy common room", "Wipe dining table", "Empty the bins", "Clean bathroom", "Wash windows"].map((title, index) => ({
    id: `chore-open-${index + 1}`, householdId, title, points: 3, deadline: `2026-12-0${index + 1}`, status: "OPEN",
  })),
];
const expense = { id: expenseId, title: "Shared groceries", amount: 10, date: "2026-11-21", deadline: "2026-12-01", createdByMemberId: "member-2" };
const share = { id: "share-1", expenseId, memberId: "member-1", amountShare: 10, status: "OPEN" };
const item = { id: "item-1", householdId, name: "Test milk", status: "OPEN", points: 1 };

export function weatherFixture(name = "Winterthur") {
  return {
    location: { name, country: "Switzerland", region: "Zurich", timezone: "Europe/Zurich" },
    current: { temperature: 0, apparentTemperature: null, humidity: 60, windSpeed: 5, precipitation: 0,
      weatherCode: 3, condition: "Bedeckt", conditionCategory: "OVERCAST", isDay: true,
      observedAt: "2026-12-13T11:00:00+01:00" },
    forecast: Array.from({ length: 5 }, (_, day) => ({ date: `2026-12-${13 + day}`, minTemperature: null,
      maxTemperature: 3, weatherCode: 3, condition: "Bedeckt", conditionCategory: "OVERCAST",
      precipitationProbability: 0, precipitationSum: 0, snowfallSum: 0, maxWindSpeed: 4, maxWindGusts: 8,
      householdTip: "Plane deine Haushaltsarbeiten passend zum lokalen Wetter." })),
    updatedAt: "2026-12-13T10:05:00Z", source: "Open-Meteo",
  };
}

function pageOf(content, pageNumber = 1, pageSize = 5) {
  const number = Number(pageNumber) - 1;
  const size = Number(pageSize);
  const totalPages = Math.ceil(content.length / size);
  return {
    content: content.slice(number * size, (number + 1) * size), number, size, totalPages,
    totalElements: content.length, first: number === 0, last: number + 1 >= totalPages,
  };
}

const getResponses = {
  "/api/households": () => [household],
  "/api/super-admin/households": () => [{ id: householdId, name: household.name, place: household.place }],
  "/api/super-admin/households/household-1/members": () => members.map(({ id, name, role }) => ({ id, name, role, status: "ACTIVE" })),
  "/api/households/household-1": () => household,
  "/api/households/household-1/weather": () => weatherFixture(),
  "/api/members": () => members,
  "/api/roomie-scores": () => [],
  "/api/roomie-scores/breakdown": ({ householdId, month, memberId }) => ({
    householdId, month, memberId, chorePoints: 0, shoppingPoints: 0, reliabilityPoints: 0, totalScore: 0, entries: [],
  }),
  "/api/chores": ({ status }) => chores.filter((chore) => !status || status === chore.status),
  "/api/chores/paged": ({ householdId, status, assignedMemberId, pageNumber, pageSize }) => {
    const matching = chores.filter((chore) => chore.householdId === householdId && (!status || chore.status === status)
      && (!assignedMemberId || chore.assignedMemberId === assignedMemberId));
    return pageOf(matching, pageNumber, pageSize);
  },
  ...Object.fromEntries(chores.map((chore) => [`/api/chores/${chore.id}`, () => chore])),
  "/api/chore-rotations": () => [{
    id: "rotation-1", householdId, title: "Kitchen rotation", weekday: "SUNDAY", points: 2,
    orderedMemberIds: members.map(({ id }) => id), nextMemberIndex: 0, nextDueDate: "2026-11-29",
    currentChoreId: "chore-2", active: true,
  }],
  "/api/shopping-items": ({ status }) => !status || status === "OPEN" ? [item] : [],
  "/api/shopping-items/paged": ({ status, pageNumber }) => pageOf(status === "BOUGHT" ? [] : [item], pageNumber),
  "/api/shopping-items/item-1": () => item,
  "/api/expenses": ({ createdByMemberId }) => createdByMemberId === expense.createdByMemberId ? [expense] : [],
  "/api/expenses/expense-1": () => expense,
  "/api/expenses/paged": ({ memberId, actingMemberId, pageNumber }) => ({
    page: pageOf([{ expense, shares: [share] }], pageNumber),
    householdTotals: { openCents: "1000", paidCents: "0" },
    memberTotals: { openCents: (memberId ?? actingMemberId) === share.memberId ? "1000" : "0", paidCents: "0" },
  }),
  "/api/expense-shares": () => [share],
};

const mutationResponses = {
  "POST /api/ai/chat": [200, { reply: "In dieser WG ist noch eine Aufgabe offen." }],
  "POST /api/households": [201, { id: "test-household" }],
  "POST /api/members": [201, {}],
  "POST /api/chores": [201, {}],
  "POST /api/chore-rotations": [201, {}],
  "POST /api/shopping-items": [201, {}],
  "POST /api/expenses": [201, {}],
  "PUT /api/chores/chore-1/assign": [200, {}],
  "PUT /api/chores/chore-2/complete": [200, {}],
  "PUT /api/shopping-items/item-1/buy": [200, {}],
  "PUT /api/expense-shares/share-1/pay": [200, {}],
};

const aiDrafts = {
  CHORE: { title: "Küche reinigen", points: 5, deadline: "2026-12-13", notes: "" },
  SHOPPING: { name: "Hafermilch", quantity: "2 L", notes: "", points: 1 },
  EXPENSE: { title: "Putzmittel", amount: "30.00", date: "2026-12-12", deadline: null,
    notes: "", memberIds: ["member-2"], suggestedDate: "2026-12-12" },
};

export function createMockRoomiesApi(tokens, { real = false } = {}) {
  const requests = [];
  const failures = new Map();
  const overrides = new Map();
  const superAdmins = new Set();
  const acceptedHeaders = new Set(tokens.map((token) => `Bearer ${token}`));
  const memberships = new Map(tokens.map((token, index) => {
    const member = members[index];
    return [`Bearer ${token}`, [{ householdId, householdName: household.name,
      memberId: member.id, memberName: member.name, role: member.role }]];
  }));

  async function handle(request, response) {
    const { method, headers } = request;
    const url = new URL(request.url, "http://mock-api.test");
    const path = url.pathname;
    const params = Object.fromEntries(url.searchParams);
    const rawBody = await text(request);
    const body = rawBody ? JSON.parse(rawBody) : null;
    const actingMemberId = headers["x-roomies-acting-member"];
    const superAdmin = real && superAdmins.has(headers.authorization);
    const actingMember = actingMemberId && superAdmin ? members.find(({ id }) => id === actingMemberId) : null;
    const currentMemberships = actingMember ? [{ householdId, householdName: household.name,
      memberId: actingMember.id, memberName: actingMember.name, role: actingMember.role }]
      : memberships.get(headers.authorization) ?? [];
    const call = { method, path, params, body, authorization: headers.authorization, ...(actingMemberId && { actingMemberId }) };
    requests.push(call);

    const key = `${method} ${path}`;
    const query = real && (key === "GET /api/roomie-scores/breakdown" || key === "GET /api/expenses/paged")
      ? { ...params, memberId: currentMemberships.find((row) => row.householdId === params.householdId)?.memberId }
      : params;
    const adminDenied = (path.startsWith("/api/super-admin/") && !superAdmin) || (actingMemberId && !actingMember);
    const failure = acceptedHeaders.has(headers.authorization) ? (adminDenied ? 403 : failures.get(key)) : 401;
    const draft = key === "POST /api/ai/drafts" && Object.hasOwn(aiDrafts, body?.type)
      ? [200, { type: body.type, draft: aiDrafts[body.type], missingFields: [], messages: [] }] : null;
    const [status, value] = failure ? [failure, { message: "Private backend diagnostic" }]
      : overrides.get(key)?.(call) ?? (key === "GET /api/onboarding/memberships" && real
        ? [200, currentMemberships]
        : method === "GET" && getResponses[path] ? [200, getResponses[path](query)] : draft ?? mutationResponses[key] ?? [404, {}]);
    response.writeHead(status, { "content-type": "application/json",
      ...(superAdmin && key === "GET /api/onboarding/memberships" && { "x-roomies-super-admin": "true" }),
    }).end(status === 204 ? "" : JSON.stringify(value));
  }

  return { requests, failures, overrides, memberships, superAdmins, handle };
}
