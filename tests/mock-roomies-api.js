import { text } from "node:stream/consumers";

const householdId = "household-1";
const expenseId = "expense-1";
const members = [
  { id: "member-1", householdId, name: "Test Member", email: "test@example.test", role: "ADMIN" },
  { id: "member-2", householdId, name: "Second Member", email: "second@example.test", role: "MEMBER" },
];
const chores = [
  { id: "chore-1", householdId, title: "Take out recycling", points: 2, deadline: "2026-11-28", status: "OPEN" },
  { id: "chore-2", householdId, title: "Sweep the kitchen", points: 2, deadline: "2026-11-29", status: "ASSIGNED", assignedMemberId: "member-1", rotationId: "rotation-1" },
];
const expense = { id: expenseId, title: "Shared groceries", amount: 10, date: "2026-11-21", deadline: "2026-12-01", createdByMemberId: "member-2" };

const getResponses = {
  "/api/households": () => [{ id: householdId, name: "Test Household", address: "Wiesenweg 1", place: "Winterthur" }],
  "/api/members": () => members,
  "/api/chores": ({ status }) => chores.filter((chore) => !status || status === chore.status),
  "/api/chores/chore-2": () => chores[1],
  "/api/chore-rotations": () => [{
    id: "rotation-1", householdId, title: "Kitchen rotation", weekday: "SUNDAY", points: 2,
    orderedMemberIds: members.map(({ id }) => id), nextMemberIndex: 0, nextDueDate: "2026-11-29",
    currentChoreId: "chore-2", active: true,
  }],
  "/api/shopping-items": ({ status }) => !status || status === "OPEN"
    ? [{ id: "item-1", householdId, name: "Test milk", status: "OPEN" }] : [],
  "/api/expenses": ({ createdByMemberId }) => createdByMemberId === expense.createdByMemberId ? [expense] : [],
  "/api/expenses/expense-1": () => expense,
  "/api/expense-shares": () => [{ id: "share-1", expenseId, memberId: "member-1", amountShare: 10, status: "OPEN" }],
};

const mutationResponses = {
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

export function createMockRoomiesApi(tokens) {
  const requests = [];
  const failures = new Map();
  const acceptedHeaders = new Set(tokens.map((token) => `Bearer ${token}`));

  async function handle(request, response) {
    const { method, headers } = request;
    const url = new URL(request.url, "http://mock-api.test");
    const path = url.pathname;
    const params = Object.fromEntries(url.searchParams);
    const rawBody = await text(request);
    const body = rawBody ? JSON.parse(rawBody) : null;
    requests.push({ method, path, params, body, authorization: headers.authorization });

    const key = `${method} ${path}`;
    const failure = acceptedHeaders.has(headers.authorization) ? failures.get(key) : 401;
    const [status, value] = failure ? [failure, { message: "Private backend diagnostic" }]
      : method === "GET" && getResponses[path] ? [200, getResponses[path](params)]
      : mutationResponses[key] ?? [404, {}];
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
  }

  return { requests, failures, handle };
}
