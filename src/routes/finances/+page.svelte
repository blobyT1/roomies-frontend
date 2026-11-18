<script>
  import { enhance } from "$app/forms";
  import { navigating, page } from "$app/state";
  import CreateExpenseForm from "./CreateExpenseForm.svelte";
  import { formatAmount, formatCents, shareCents } from "./amounts.js";

  let { data, form } = $props();
  let { households, householdId, members, actingMemberId, expenses, householdError, membersError, expensesError } = $derived(data);
  let memberNames = $derived(new Map(members.map(({ id, name }) => [id, name])));
  let feedback = $derived(form?.householdId === page.url.searchParams.get("householdId") ? form : null);
  let loading = $derived(navigating.to?.route.id === "/finances");
  let submitting = $state(false);

  let actionQuery = $derived.by(() => {
    const params = new URLSearchParams({ householdId });
    if (actingMemberId) params.set("actingMemberId", actingMemberId);
    return `?${params}&`;
  });

  let totals = $derived.by(() => {
    const sum = { OPEN: 0n, PAID: 0n };
    for (const { shares } of expenses) {
      for (const share of shares) {
        if (Object.hasOwn(sum, share.status)) sum[share.status] += shareCents(share.amountShare);
      }
    }
    return sum;
  });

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

<h1 class="mb-2">Finances</h1>
<p class="lead mb-4">Manage shared expenses.</p>

{#if households.length > 0}
  <div class="row g-3 mb-4">
    <form class="col-sm-6 col-lg-4" method="get">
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
          <label class="form-label fw-semibold" for="acting-member">Acting member (development only)</label>
          <select class="form-select" id="acting-member" name="actingMemberId" value={actingMemberId}
            aria-describedby="acting-member-help" onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">Select a member</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <div class="form-text" id="acting-member-help">Simulates a household member for testing payment confirmation.</div>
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
    <section class="mb-4" aria-labelledby="share-totals">
      <h2 class="h5 mb-3" id="share-totals">Expense share totals</h2>
      {#if expensesError || expenses.some((expense) => expense.sharesError)}
        <p class="text-body-secondary">Totals are unavailable until all expense shares can be loaded.</p>
      {:else}
        <div class="row g-3">
          <div class="col-sm-6">
            <dl class="card card-body h-100 mb-0">
              <dt><span class="badge text-bg-warning">OPEN</span></dt>
              <dd class="fs-4 text-break mb-0 mt-1">{formatCents(totals.OPEN)}</dd>
            </dl>
          </div>
          <div class="col-sm-6">
            <dl class="card card-body h-100 mb-0">
              <dt><span class="badge text-bg-success">PAID</span></dt>
              <dd class="fs-4 text-break mb-0 mt-1">{formatCents(totals.PAID)}</dd>
            </dl>
          </div>
        </div>
      {/if}
    </section>

    {#if members.length > 0}
      {#key householdId}
        <CreateExpenseForm {members} values={feedback?.values} action={`${actionQuery}/createExpense`}
          {submitting} {enhanceMutation} />
      {/key}
    {:else}
      <p class="text-body-secondary">This household needs a member before an expense can be added.</p>
    {/if}

    <h2 class="h5 mb-3">Household expenses</h2>
    {#if expensesError}
      <p class="alert alert-warning" role="alert">{expensesError}</p>
    {:else if expenses.length === 0}
      <p class="text-body-secondary">This household has no recorded expenses yet.</p>
    {:else}
      <div class="d-grid gap-3">
        {#each expenses as expense (expense.id)}
          <article class="card card-body">
            <div class="d-flex flex-wrap align-items-baseline justify-content-between column-gap-3 mb-2">
              <h3 class="h6 text-break mb-0">{expense.title}</h3>
              <strong class="text-break">{formatAmount(expense.amount)}</strong>
            </div>
            <div class="d-flex flex-wrap gap-2 column-gap-3 small text-body-secondary">
              <span>Recorded by {memberNames.get(expense.createdByMemberId)}</span>
              <span>Date <time datetime={expense.date}>{expense.date}</time></span>
              {#if expense.deadline}<span>Due <time datetime={expense.deadline}>{expense.deadline}</time></span>{/if}
            </div>
            {#if expense.notes?.trim()}<p class="text-break mt-2 mb-0">{expense.notes}</p>{/if}

            <h4 class="small fw-semibold mt-3 mb-2">Expense shares</h4>
            {#if expense.sharesError}
              <p class="text-body-secondary mb-0" role="status">Could not load shares for this expense.</p>
            {:else if expense.shares.length === 0}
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
                          <button type="submit" class="btn btn-sm btn-outline-success" disabled={submitting}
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
    {/if}
  {/if}
</div>
