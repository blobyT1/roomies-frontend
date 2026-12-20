<script>
  import { withAdminContext } from "#lib/admin-context.js";
  import { enhance } from "$app/forms";
  import { navigating } from "$app/state";
  import ListPagination from "#lib/ListPagination.svelte";
  import PageInfo from "#lib/PageInfo.svelte";
  import CreateExpenseForm from "./CreateExpenseForm.svelte";
  import { formatAmount, formatCents, shareCents } from "./amounts.js";
  import { expenseFilters } from "./filters.js";

  let { data, form } = $props();
  let { households, householdId, members, actingMemberId, expenses, filter, pagination, householdTotals, memberTotals,
    householdError, membersError, expensesError } = $derived(data);
  let memberNames = $derived(new Map(members.map(({ id, name }) => [id, name])));
  let eligibleMembers = $derived(data.membership ? members.filter(({ active }) => active) : members);
  let actingMemberName = $derived(data.membership?.memberName ?? memberNames.get(actingMemberId));
  let feedback = $derived(form?.householdId === householdId ? form : null);
  let loading = $derived.by(() => {
    const destination = navigating.to;
    return destination?.route.id === "/finances"
      && ((destination.url.searchParams.get("householdId") ?? "") !== householdId
        || (!data.membership && (destination.url.searchParams.get("actingMemberId") ?? "") !== actingMemberId));
  });
  let submitting = $state(false);

  let activeFilter = $derived(expenseFilters.find(({ id }) => id === filter));
  let personalFilter = $derived(activeFilter.id === "my-debts" || activeFilter.id === "owed-to-me");
  let actionQuery = $derived(`${withAdminContext(financesQuery(activeFilter.id,
    (pagination?.number ?? 0) + 1), data.adminContext)}&`);

  function financesQuery(filter, pageNumber = 1) {
    const params = new URLSearchParams({ householdId });
    if (!data.membership && actingMemberId) params.set("actingMemberId", actingMemberId);
    if (filter !== "all") params.set("filter", filter);
    if (pageNumber > 1) params.set("pageNumber", pageNumber);
    return `?${params}`;
  }

  function enhanceMutation({ cancel }) {
    if (submitting) {
      cancel();
      return;
    }

    submitting = true;
    return async ({ update }) => {
      try {
        await update({ navigate: false });
      } finally {
        submitting = false;
      }
    };
  }
</script>

{#snippet totalCards(amounts)}
  <div class="row g-3">
    {#each ["OPEN", "PAID"] as status (status)}
      <div class="col-6">
        <dl class="card card-body h-100 mb-0">
          <dt><span class="badge {status === 'PAID' ? 'text-bg-success' : 'text-bg-warning'}">{status}</span></dt>
          <dd class="fs-4 text-break mb-0 mt-1">{formatCents(BigInt(status === "OPEN" ? amounts.openCents : amounts.paidCents))}</dd>
        </dl>
      </div>
    {/each}
  </div>
{/snippet}

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Finances</h1>
  <PageInfo title="Finances" description="Record shared expenses, split costs between Members and track payments. Paying your share by the deadline earns 3 Reliability Points." />
</div>
<p class="lead mb-4">Manage shared expenses.</p>

{#if data.environment === "DEMO" && households.length > 0}
  <div class="row g-3 mb-4">
    <form class="col-sm-6 col-lg-4" method="get">
      {#if activeFilter.id !== "all"}<input type="hidden" name="filter" value={activeFilter.id} />{/if}
      <label class="form-label fw-semibold" for="household">Household</label>
      <select class="form-select" id="household" name="householdId" value={householdId}
        onchange={(event) => event.currentTarget.form.requestSubmit()}>
        <option value="">Select a household</option>
        {#each households as household (household.id)}
          <option value={household.id}>{household.name}</option>
        {/each}
      </select>
      <noscript><button class="btn btn-secondary mt-2" type="submit">Show finances</button></noscript>
    </form>

    {#if householdId && members.length > 0}
      {#key householdId}
        <form class="col-sm-6 col-lg-4" method="get">
          <input type="hidden" name="householdId" value={householdId} />
          {#if activeFilter.id !== "all"}<input type="hidden" name="filter" value={activeFilter.id} />{/if}
          <label class="form-label fw-semibold" for="acting-member">Acting member (development only)</label>
          <select class="form-select" id="acting-member" name="actingMemberId" value={actingMemberId}
            aria-describedby="acting-member-help" onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">Select a member</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <div class="form-text" id="acting-member-help">Select a household member to view their totals and filter expenses.</div>
          <noscript><button class="btn btn-secondary mt-2" type="submit">Use this member</button></noscript>
        </form>
      {/key}
    {/if}
  </div>
{/if}

{#if loading}<p class="text-body-secondary" role="status">Loading finances…</p>{/if}

<div hidden={loading}>
  {#if feedback?.success}
    <p class="alert alert-success" role="status">{feedback.success}</p>
  {:else if feedback?.error}
    <p class="alert alert-danger" role="alert">{feedback.error}</p>
  {/if}

  {#if householdError || membersError}
    <p class="alert alert-warning" role="alert">{householdError || membersError}</p>
  {:else if households.length === 0}
    <p class="text-body-secondary">No households are available.</p>
  {:else if !householdId}
    <p class="text-body-secondary">Select a household to view its finances.</p>
  {:else}
    <div class="row g-4 mb-4">
      <section class="col-lg-6" aria-labelledby="share-totals">
        <h2 class="h5 mb-3" id="share-totals">Total expenses of our household</h2>
        {#if !householdTotals}
          <p class="text-body-secondary">Totals are unavailable until all expense shares can be loaded.</p>
        {:else}
          {@render totalCards(householdTotals)}
        {/if}
      </section>

      <section class="col-lg-6" aria-labelledby="member-share-totals">
        <h2 class="h5 text-break mb-3" id="member-share-totals">Member expense totals{actingMemberName ? ` for ${actingMemberName}` : ""}</h2>
        {#if !actingMemberId}
          <p class="text-body-secondary">Select an acting member to view their own shares.</p>
        {:else if !memberTotals}
          <p class="text-body-secondary">Member totals are unavailable until all expense shares can be loaded.</p>
        {:else}
          {@render totalCards(memberTotals)}
        {/if}
      </section>
    </div>

    {#if eligibleMembers.length > 0}
      {#key householdId}
        <details class="card mb-4" open={Boolean(feedback?.values)}>
          <summary class="fw-semibold roomies-accent-text p-3">Add an expense</summary>
          <CreateExpenseForm members={eligibleMembers} recorderName={data.membership?.memberName} values={feedback?.values} action={`${actionQuery}/createExpense`}
            {submitting} {enhanceMutation} />
        </details>
      {/key}
    {:else}
      <p class="text-body-secondary">This household needs a member before an expense can be added.</p>
    {/if}

    <h2 class="h5 mb-3">Household expenses</h2>
    <nav class="d-flex flex-wrap gap-2 mb-3" aria-label="Filter household expenses" data-sveltekit-reset="false">
      {#each expenseFilters as filter (filter.id)}
        <a class="btn btn-sm {activeFilter.id === filter.id ? 'btn-roomies' : 'btn-outline-secondary'}"
          href={financesQuery(filter.id)} aria-current={activeFilter.id === filter.id ? "true" : undefined}>{filter.label}</a>
      {/each}
    </nav>

    {#if expensesError}
      <p class="alert alert-warning" role="alert">{expensesError}</p>
    {:else if personalFilter && !actingMemberId}
      <p class="text-body-secondary">Select an acting member to use this filter.</p>
    {:else}
      {#if expenses.length === 0}
        <p class="text-body-secondary">{activeFilter.empty}</p>
      {/if}
      <div class="d-grid gap-3">
        {#each expenses as expense (expense.id)}
          <article class="card card-body">
            <div class="d-flex flex-wrap align-items-baseline justify-content-between column-gap-3 mb-2">
              <h3 class="h6 text-break mb-0">{expense.title}</h3>
              <div class="text-break">
                {#if personalFilter}<span class="small text-body-secondary me-1">Expense total</span>{/if}
                <strong>{formatAmount(expense.amount)}</strong>
              </div>
            </div>
            <div class="d-flex flex-wrap gap-2 column-gap-3 small text-body-secondary">
              <span>Recorded by {memberNames.get(expense.createdByMemberId)}</span>
              <span>Date <time datetime={expense.date}>{expense.date}</time></span>
              {#if expense.deadline}<span>Due <time datetime={expense.deadline}>{expense.deadline}</time></span>{/if}
            </div>
            {#if expense.notes?.trim()}<p class="text-break mt-2 mb-0">{expense.notes}</p>{/if}

            <h4 class="small fw-semibold mt-3 mb-2">Expense shares</h4>
            {#if expense.shares.length === 0}
              <p class="text-body-secondary mb-0">No shares are recorded for this expense.</p>
            {:else}
              <ul class="list-group list-group-flush border-top">
                {#each expense.shares as share (share.id)}
                  <li class="list-group-item px-0 d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <div class="text-break">
                      <span>{memberNames.get(share.memberId)}</span>
                      {#if share.paidAt}
                        <div class="small text-body-secondary">Paid <time datetime={share.paidAt}>{share.paidAt.slice(0, 19).replace("T", " ")}</time></div>
                      {/if}
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2">
                      <strong>{formatCents(shareCents(share.amountShare))}</strong>
                      <span class="badge {share.status === 'PAID' ? 'text-bg-success' : 'text-bg-warning'}">{share.status}</span>
                      {#if share.status === "OPEN" && share.memberId === actingMemberId}
                        <form method="post" action={`${actionQuery}/confirmPayment`} use:enhance={enhanceMutation}>
                          <input type="hidden" name="expenseId" value={expense.id} />
                          <input type="hidden" name="shareId" value={share.id} />
                          <button type="submit" class="btn btn-sm btn-outline-roomies" disabled={submitting}
                            aria-label={`Confirm Payment for ${expense.title}`}>Confirm Payment</button>
                        </form>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
            {/if}
          </article>
        {/each}
      </div>
      <ListPagination {pagination} label="Expense pages" hrefFor={(number) => financesQuery(activeFilter.id, number)} />
    {/if}
  {/if}
</div>
