<script>
  import { enhance } from "$app/forms";
  import { navigating, page } from "$app/state";
  import PageInfo from "#lib/PageInfo.svelte";
  import { goalForMonth, monthlyGoalKey, readMonthlyGoals } from "#lib/monthly-goals.js";
  import { roomieScoreParts } from "#lib/roomie-score-parts.js";

  let { data, form } = $props();
  let { households, householdId, members, error, scores, scoreMonth, currentMonth, scoreError } = $derived(data);
  let feedback = $derived(form?.householdId === householdId ? form : null);
  let loading = $derived(navigating.to?.route.id === "/members");
  let submitting = $state(false);
  let scoreScale = $derived(scores.reduce((highest, { totalScore }) => Math.max(highest, totalScore), 1));
  let requestedMemberId = $derived(page.url.searchParams.get("memberId"));
  let demoMemberId = $derived(data.environment === "DEMO" && members.some(({ id }) => id === requestedMemberId)
    ? requestedMemberId : "");
  let ownMemberId = $derived(data.membership?.memberId ?? demoMemberId);
  let currentMonthHref = $derived(`/members?${new URLSearchParams({
    householdId, ...(demoMemberId ? { memberId: demoMemberId } : {}),
  })}#roomie-leaderboard`);
  let goalTarget = $state(null);

  $effect(() => {
    goalTarget = ownMemberId && scoreMonth === currentMonth
      ? goalForMonth(readMonthlyGoals(monthlyGoalKey(data.environment, householdId, ownMemberId)), currentMonth)
      : null;
  });

  function enhanceMemberForm({ cancel }) {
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

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Members</h1>
  <PageInfo title="Members" description="View household members and their monthly Roomie Scores. Compare rankings, explore previous months and see Monthly Winners. Household admins can also deactivate Members." />
</div>
<p class="lead mb-4">View your shared flat members.</p>

{#if data.environment === "DEMO" && households.length > 0}
  <form class="col-sm-8 col-md-6 col-lg-4 mb-4" method="get">
    {#if scoreMonth !== currentMonth}<input type="hidden" name="month" value={scoreMonth} />{/if}
    <label class="form-label fw-semibold" for="household">Household</label>
    <select class="form-select" id="household" name="householdId" value={householdId}
      onchange={(event) => event.currentTarget.form.requestSubmit()}>
      <option value="">Select a household</option>
      {#each households as household (household.id)}
        <option value={household.id}>{household.name}</option>
      {/each}
    </select>
    <noscript><button class="btn btn-secondary mt-2" type="submit">Show members</button></noscript>
  </form>
{/if}

{#if loading}<p class="text-body-secondary" role="status">Loading members…</p>{/if}

<div hidden={loading}>
  {#if feedback?.success}
    <p class="alert alert-success" role="status">{feedback.success}</p>
  {:else if feedback?.error && feedback.error !== error}
    <p class="alert alert-danger" role="alert">{feedback.error}</p>
  {/if}

  {#if data.membership}
    <p class="text-body-secondary">
      {#if data.membership.role === "ADMIN"}
        <a class="roomies-link" href={`/household?householdId=${encodeURIComponent(householdId)}#invite-members`}>Invite members</a> with a Join Code.
      {:else}
        Ask your household admin for a Join Code to invite someone.
      {/if}
    </p>
  {:else if householdId}
    {#key householdId}
      <details class="card mb-4" open={Boolean(feedback?.values)}>
        <summary class="fw-semibold roomies-accent-text p-3">Add a member</summary>
        <form class="card-body border-top d-flex flex-column" method="post" action={`?householdId=${encodeURIComponent(householdId)}&/createMember`}
          use:enhance={enhanceMemberForm}>
          <div class="row g-3 mb-3">
            <div class="col-md-6">
              <label class="form-label" for="member-name">Name</label>
              <input class="form-control" id="member-name" name="name" value={feedback?.values?.name ?? ""} required />
            </div>
            <div class="col-md-6">
              <label class="form-label" for="member-email">Email</label>
              <input class="form-control" id="member-email" name="email" type="email" value={feedback?.values?.email ?? ""} required />
            </div>
          </div>
          <button class="btn btn-roomies align-self-start" type="submit" disabled={submitting}>
            {submitting ? "Adding member…" : "Add member"}
          </button>
        </form>
      </details>
    {/key}
  {/if}

  {#if error}
    <p class="alert alert-warning" role="alert">{error}</p>
  {:else if households.length === 0}
    <p class="text-body-secondary">No households are available.</p>
  {:else if !householdId}
    <p class="text-body-secondary">Select a household to view its members.</p>
  {:else}
    <h2 class="h5 mb-3">Household members</h2>
    {#if members.length === 0}
      <p class="text-body-secondary">This household has no members yet.</p>
    {:else}
      <ul class="list-group" aria-label="Household members">
        {#each members as member (member.id)}
          <li class="list-group-item py-3">
            <div class="d-flex justify-content-between align-items-start gap-3">
              <div class="text-break">
                <strong class="d-block">{member.name}</strong>
                <div class="small text-body-secondary">{member.email}</div>
              </div>
              <div class="d-flex flex-wrap justify-content-end gap-1">
                <span class="badge {member.role === 'ADMIN' ? 'roomies-tint roomies-accent-text' : 'text-bg-secondary'}">{member.role}</span>
                {#if data.membership}
                  <span class="badge {member.status === 'ACTIVE' ? 'text-bg-success' : 'text-bg-secondary'}">{member.status}</span>
                {/if}
              </div>
            </div>
            {#if data.membership?.role === "ADMIN" && member.status === "ACTIVE" && member.role === "MEMBER" && member.id !== data.membership.memberId}
              <details class="mt-2">
                <summary class="roomies-accent-text small">Deactivate {member.name}</summary>
                <form class="mt-2" method="post" action={`?householdId=${encodeURIComponent(householdId)}&/deactivateMember`} use:enhance={enhanceMemberForm}>
                  <input type="hidden" name="memberId" value={member.id} />
                  <p class="small mb-2">This member will lose access to the household. Historical records and unpaid expense shares will be kept.</p>
                  <button type="submit" class="btn btn-sm btn-outline-danger" disabled={submitting}>Confirm deactivation</button>
                </form>
              </details>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if householdId}
    <section class="card card-body mt-4" aria-labelledby="roomie-leaderboard">
      <h2 class="h5" id="roomie-leaderboard">Roomie Score Leaderboard</h2>
      <p class="small text-body-secondary">Month <time datetime={scoreMonth}>{scoreMonth}</time></p>
      <form method="get" class="d-flex flex-wrap align-items-end gap-2 mb-3">
        <input type="hidden" name="householdId" value={householdId} />
        {#if demoMemberId}<input type="hidden" name="memberId" value={demoMemberId} />{/if}
        <div>
          <label class="form-label" for="score-month">Leaderboard month</label>
          <input class="form-control" type="month" id="score-month" name="month" value={scoreMonth} max={currentMonth} required />
        </div>
        <button class="btn btn-outline-roomies" type="submit">Show month</button>
        <a class="btn btn-outline-roomies" href={currentMonthHref}>Current month</a>
      </form>
      {#if scoreError}
        <p class="alert alert-warning mb-0" role="alert">{scoreError}</p>
      {:else if scores.length === 0}
        <p class="text-body-secondary mb-0">No Roomie Scores are recorded for this month.</p>
      {:else}
        {#if scores.every(({ totalScore }) => totalScore === 0)}
          <p class="text-body-secondary">No points have been earned this month.</p>
        {/if}
        <div class="table-responsive">
          <table class="table align-middle mb-0">
            <caption class="visually-hidden">Roomie Scores for {scoreMonth}</caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Member</th>
                <th scope="col">Total score</th>
                {#each roomieScoreParts as { key, label, color } (key)}
                  <th scope="col" class="d-none d-md-table-cell"><span class="roomie-score-dot" style:background-color={color} aria-hidden="true"></span> {label}</th>
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each scores as score (score.memberId)}
                {@const ownScore = score.memberId === ownMemberId}
                <tr class:own-score={ownScore}>
                  <td>{score.rank}</td>
                  <th scope="row">
                    {score.memberName}
                    {#if ownScore}<span class="badge roomies-tint roomies-accent-text">You</span>{/if}
                    {#if score.monthlyWinner && score.totalScore > 0}
                      <span class="badge roomies-tint roomies-accent-text text-wrap">Monthly Winner</span>
                    {/if}
                    <details class="d-md-none mt-1 small fw-normal">
                      <summary class="roomies-accent-text">Point breakdown</summary>
                      <dl class="mb-0 mt-2">
                        {#each roomieScoreParts as { key, label, color } (key)}
                          <dt><span class="roomie-score-dot" style:background-color={color} aria-hidden="true"></span> {label}</dt>
                          <dd class="mb-1">{score[key]}</dd>
                        {/each}
                      </dl>
                    </details>
                  </th>
                  <td class="fw-semibold">
                    {score.totalScore}
                    <div class="score-bar mt-1" aria-hidden="true">
                      {#each roomieScoreParts as { key, color } (key)}
                        <span style:width={`${100 * score[key] / scoreScale}%`} style:background-color={color}></span>
                      {/each}
                    </div>
                    {#if ownScore && goalTarget && scoreMonth === currentMonth}
                      <span class="small d-block mt-1 roomies-accent-text fw-normal">Goal {score.totalScore}/{goalTarget}</span>
                    {/if}
                  </td>
                  {#each roomieScoreParts as { key } (key)}<td class="d-none d-md-table-cell">{score[key]}</td>{/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .own-score {
    --bs-table-bg: var(--roomies-tint);
  }

  tbody th {
    overflow-wrap: anywhere;
  }

  .score-bar {
    display: flex;
    min-width: 7rem;
    height: 0.6rem;
    overflow: hidden;
    border-radius: 1rem;
    background: var(--roomie-score-track);
  }

  .score-bar span {
    flex: 0 0 auto;
  }

  @media (max-width: 767.98px) {
    .score-bar {
      min-width: 4rem;
    }
  }
</style>
