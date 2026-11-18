<script>
  import { navigating } from "$app/state";
  import { formatAmount } from "./finances/amounts.js";

  let { data } = $props();
  let {
    households, householdId, members, memberId, choreCounts, payments,
    householdError, choreError, memberError, paymentError,
  } = $derived(data);
  let selectedMember = $derived(members.find(({ id }) => id === memberId));
  let householdQuery = $derived(householdId ? `?${new URLSearchParams({ householdId })}` : "");
  let loading = $derived(navigating.to?.route.id === "/");

  const choreStatuses = [
    { key: "OPEN", label: "OPEN", badge: "text-bg-secondary" },
    { key: "ASSIGNED", label: "ASSIGNED", badge: "text-bg-warning" },
    { key: "DONE", label: "DONE", badge: "text-bg-success" },
    { key: "total", label: "Total", badge: "text-bg-dark" },
  ];
  const paymentStatuses = [
    { key: "OPEN", badge: "text-bg-warning" },
    { key: "PAID", badge: "text-bg-success" },
  ];
  const links = [
    { label: "Chores", href: "/chores" },
    { label: "Shopping List", href: "/shopping" },
    { label: "Finances", href: "/finances" },
    { label: "Members", href: "/members" },
    { label: "Household", href: "/household" },
  ];
</script>

<header class="roomies-intro rounded-3 p-4 p-md-5 mb-4">
  <h1 class="display-5 fw-semibold mb-2">Roomies Dashboard</h1>
  <p class="lead mb-0">Your shared flat, organized in one place.</p>
</header>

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
      <noscript><button class="btn btn-secondary mt-2" type="submit">Show dashboard</button></noscript>
    </form>

    {#if householdId && members.length > 0}
      {#key householdId}
        <form class="col-sm-6 col-lg-4" method="get" hidden={loading}>
          <input type="hidden" name="householdId" value={householdId} />
          <label class="form-label fw-semibold" for="member">Member (development only)</label>
          <select class="form-select" id="member" name="memberId" value={memberId}
            onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">Select a member</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <noscript><button class="btn btn-secondary mt-2" type="submit">Show payments</button></noscript>
        </form>
      {/key}
    {/if}
  </div>
{/if}

{#if loading}<p class="text-body-secondary" role="status">Loading dashboard…</p>{/if}

<div hidden={loading}>
  {#if householdError}
    <p class="alert alert-warning" role="alert">{householdError}</p>
  {:else if households.length === 0}
    <p class="text-body-secondary">No households are available. Add a household to get started.</p>
  {:else if !householdId}
    <p class="text-body-secondary">Select a household to view its dashboard.</p>
  {:else}
    <section class="mb-4" aria-labelledby="chore-overview">
      <h2 class="h5 mb-3" id="chore-overview">Chore status</h2>
      {#if choreError}
        <p class="alert alert-warning" role="alert">{choreError}</p>
      {:else if choreCounts}
        {#if choreCounts.total === 0}<p class="text-body-secondary">This household has no chores yet.</p>{/if}
        <div class="row row-cols-2 row-cols-lg-4 g-3">
          {#each choreStatuses as { key, label, badge } (key)}
            <div class="col">
              <dl class="card card-body h-100 mb-0">
                <dt><span class="badge {badge}">{label}</span></dt>
                <dd class="fs-4 text-break mb-0 mt-1">{choreCounts[key]}</dd>
              </dl>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <section class="mb-4" aria-labelledby="payment-overview">
      <h2 class="h5 mb-3" id="payment-overview">Member payments</h2>
      {#if memberError || paymentError}
        <p class="alert alert-warning" role="alert">{memberError || paymentError}</p>
      {:else if members.length === 0}
        <p class="text-body-secondary">This household has no members yet.</p>
      {:else if !payments}
        <p class="text-body-secondary">Select a member to view their expense shares.</p>
      {:else}
        <p class="text-body-secondary text-break">Expense shares for {selectedMember?.name}</p>
        {#if payments.OPEN.count + payments.PAID.count === 0}
          <p class="text-body-secondary">This member has no recorded expense shares yet.</p>
        {/if}
        <div class="row row-cols-1 row-cols-sm-2 g-3">
          {#each paymentStatuses as { key, badge } (key)}
            {@const payment = payments[key]}
            <div class="col">
              <dl class="card card-body h-100 mb-0">
                <dt><span class="badge {badge}">{key}</span></dt>
                <dd class="fs-4 text-break mb-0 mt-1">{formatAmount(payment.totalAmount)}</dd>
                <dd class="small text-body-secondary mb-0">{payment.count} {payment.count === 1 ? "share" : "shares"}</dd>
              </dl>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  <h2 class="h5 mb-3" id="quick-links">Quick links</h2>
  <nav class="d-flex flex-wrap gap-2" aria-labelledby="quick-links">
    {#each links as { label, href } (href)}
      <a class="btn btn-outline-success" href={`${href}${householdQuery}`}>{label}</a>
    {/each}
  </nav>
</div>
