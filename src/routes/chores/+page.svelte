<script>
  import { enhance } from "$app/forms";
  import { page } from "$app/state";

  let { data, form } = $props();
  let { households, householdId, filter, chores, members, actingMemberId, householdError, choresError, membersError } = $derived(data);
  let memberNames = $derived(new Map(members.map(({ id, name }) => [id, name])));
  let feedback = $derived(form?.householdId === page.url.searchParams.get("householdId") ? form : null);
  let actionQuery = $derived(`${viewQuery(householdId, filter, actingMemberId)}&`);
  let submitting = $state(false);

  const filters = [
    { label: "All", value: "" },
    { label: "My assigned chores", value: "MINE" },
    { label: "OPEN", value: "OPEN" },
    { label: "ASSIGNED", value: "ASSIGNED" },
    { label: "DONE", value: "DONE" },
  ];
  const statusColors = {
    OPEN: "text-bg-secondary",
    ASSIGNED: "text-bg-warning",
    DONE: "text-bg-success",
  };

  function viewQuery(householdId, status, actingMemberId) {
    const params = new URLSearchParams({ householdId });
    if (status) params.set("status", status);
    if (actingMemberId) params.set("actingMemberId", actingMemberId);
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

<h1 class="mb-2">Chores</h1>
<p class="lead mb-4">Manage household tasks.</p>

{#if households.length > 0}
  <div class="row g-3 mb-4">
    <form class="col-sm-6 col-lg-4" method="get">
      {#if filter}<input type="hidden" name="status" value={filter} />{/if}
      <label class="form-label fw-semibold" for="household">Household</label>
      <select class="form-select" id="household" name="householdId" value={householdId}
        onchange={(event) => event.currentTarget.form.requestSubmit()}>
        <option value="">Select a household</option>
        {#each households as household (household.id)}
          <option value={household.id}>{household.name}</option>
        {/each}
      </select>
      <noscript><button class="btn btn-secondary mt-2" type="submit">Show chores</button></noscript>
    </form>

    {#if householdId}
      {#key householdId}
        <form class="col-sm-6 col-lg-4" method="get">
          <input type="hidden" name="householdId" value={householdId} />
          {#if filter}<input type="hidden" name="status" value={filter} />{/if}
          <label class="form-label fw-semibold" for="acting-member">Acting member (development only)</label>
          <select class="form-select" id="acting-member" name="actingMemberId" value={actingMemberId}
            aria-describedby="acting-member-help" disabled={members.length === 0}
            onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">{members.length ? "Select a member" : "No members available"}</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <div class="form-text" id="acting-member-help">Simulates a household member for testing chore completion.</div>
          {#if members.length}
            <noscript><button class="btn btn-secondary mt-2" type="submit">Use this member</button></noscript>
          {/if}
        </form>
      {/key}
    {/if}
  </div>
{/if}

{#if feedback?.success}
  <p class="alert alert-success" role="status">{feedback.success}</p>
{:else if feedback?.error && feedback.error !== householdError}
  <p class="alert alert-danger" role="alert">{feedback.error}</p>
{/if}

{#if householdError}
  <p class="alert alert-warning" role="alert">{householdError}</p>
{:else if households.length === 0}
  <p class="text-body-secondary">No households are available.</p>
{:else if !householdId}
  <p class="text-body-secondary">Select a household to view its chores.</p>
{:else}
  {#if membersError}
    <p class="alert alert-warning" role="alert">{membersError}</p>
  {/if}

  {#key householdId}
    <details class="card mb-4" open={Boolean(feedback?.values)}>
      <summary class="fw-semibold text-success-emphasis p-3">Add a chore</summary>
      <form class="card-body border-top d-flex flex-column" method="post" action={`${actionQuery}/createChore`} use:enhance={enhanceMutation}>
        <div class="row g-3 mb-3">
          <div class="col-lg-6">
            <label class="form-label" for="chore-title">Title</label>
            <input class="form-control" id="chore-title" name="title" value={feedback?.values?.title ?? ""} required />
          </div>
          <div class="col-sm-6 col-lg-3">
            <label class="form-label" for="chore-points">Points</label>
            <input class="form-control" id="chore-points" name="points" type="number" min="1" max="2147483647" step="1"
              value={feedback?.values?.points ?? ""} required />
          </div>
          <div class="col-sm-6 col-lg-3">
            <label class="form-label" for="chore-deadline">Deadline</label>
            <input class="form-control" id="chore-deadline" name="deadline" type="date" max="9999-12-31"
              value={feedback?.values?.deadline ?? ""} required />
          </div>
          <div class="col-12">
            <label class="form-label" for="chore-notes">Notes (optional)</label>
            <textarea class="form-control" id="chore-notes" name="notes" rows="2" value={feedback?.values?.notes ?? ""}></textarea>
          </div>
        </div>
        <button class="btn btn-success align-self-start" type="submit" disabled={submitting}>Add chore</button>
      </form>
    </details>
  {/key}

  <h2 class="h5 mb-3">Household chores</h2>
  <nav class="d-flex flex-wrap gap-2 mb-3" aria-label="Filter chores" data-sveltekit-reset="false">
    {#each filters as option (option.value)}
      <a class="btn btn-sm {filter === option.value ? 'btn-success' : 'btn-outline-secondary'}"
        aria-current={filter === option.value ? "true" : undefined}
        href={viewQuery(householdId, option.value, actingMemberId)}>{option.label}</a>
    {/each}
  </nav>

  {#if filter === "MINE" && !actingMemberId}
    <p class="text-body-secondary">Select an acting member to view their assigned chores.</p>
  {:else if choresError}
    <p class="alert alert-warning" role="alert">{choresError}</p>
  {:else if chores.length === 0}
    <p class="text-body-secondary">
      {filter === "MINE" ? "You have no assigned chores." : filter ? "No chores match this status." : "This household has no chores yet."}
    </p>
  {:else}
    <ul class="list-group" aria-label="Household chores">
      {#each chores as chore (chore.id)}
        <li class="list-group-item py-3">
          <div class="d-flex align-items-start justify-content-between gap-3">
            <h3 class="h6 text-break mb-2">{chore.title}</h3>
            <span class="badge {statusColors[chore.status] ?? 'text-bg-secondary'}">{chore.status}</span>
          </div>
          <div class="d-flex flex-wrap gap-2 column-gap-3 small text-body-secondary">
            <span>{chore.points} {chore.points === 1 ? "point" : "points"}</span>
            <span>Due <time datetime={chore.deadline}>{chore.deadline}</time></span>
            {#if chore.assignedMemberId}
              <span>Assigned to {memberNames.get(chore.assignedMemberId) ?? "unavailable member"}</span>
            {/if}
            {#if chore.completedAt}
              <span>Completed <time datetime={chore.completedAt}>{chore.completedAt.slice(0, 19).replace("T", " ")}</time></span>
            {/if}
          </div>
          {#if chore.notes?.trim()}<p class="text-break mb-0 mt-2">{chore.notes}</p>{/if}

          {#if chore.status === "OPEN"}
            <form class="d-flex flex-wrap align-items-center gap-2 mt-3" method="post"
              action={`${actionQuery}/assignChore`} use:enhance={enhanceMutation}>
              <input type="hidden" name="choreId" value={chore.id} />
              <label class="visually-hidden" for={`assignee-${chore.id}`}>Member for {chore.title}</label>
              <select class="form-select form-select-sm w-auto mw-100" id={`assignee-${chore.id}`} name="memberId"
                required disabled={members.length === 0}>
                <option value="">{members.length ? "Select a member" : "No members available"}</option>
                {#each members as member (member.id)}
                  <option value={member.id}>{member.name}</option>
                {/each}
              </select>
              <button class="btn btn-sm btn-outline-success" type="submit" disabled={submitting || members.length === 0}
                aria-label={`Assign ${chore.title}`}>Assign</button>
            </form>
          {:else if chore.status === "ASSIGNED" && actingMemberId && actingMemberId === chore.assignedMemberId}
            <form class="mt-3" method="post" action={`${actionQuery}/completeChore`} use:enhance={enhanceMutation}>
              <input type="hidden" name="choreId" value={chore.id} />
              <button class="btn btn-sm btn-outline-success" type="submit" disabled={submitting}
                aria-label={`Complete ${chore.title}`}>Complete</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{/if}
