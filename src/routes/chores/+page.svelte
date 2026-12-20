<script>
  import { withAdminContext } from "#lib/admin-context.js";
  import { enhance } from "$app/forms";
  import ListPagination from "#lib/ListPagination.svelte";
  import PageInfo from "#lib/PageInfo.svelte";
  import CreateChoreForm from "./CreateChoreForm.svelte";
  import { weekdays } from "./weekdays.js";

  let { data, form } = $props();
  let {
    households, householdId, filter, chores, pagination, rotations, members, actingMemberId,
    householdError, choresError, rotationsError, membersError,
  } = $derived(data);
  let memberNames = $derived(new Map(members.map(({ id, name }) => [id, name])));
  let eligibleMembers = $derived(data.membership ? members.filter(({ active }) => active) : members);
  let feedback = $derived(form?.householdId === householdId ? form : null);
  let actionQuery = $derived(`${withAdminContext(viewQuery(householdId, filter, actingMemberId,
    (pagination?.number ?? 0) + 1), data.adminContext)}&`);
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

  function viewQuery(householdId, status, actingMemberId, pageNumber = 1) {
    const params = new URLSearchParams({ householdId });
    if (status) params.set("status", status);
    if (!data.membership && actingMemberId) params.set("actingMemberId", actingMemberId);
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

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Chores</h1>
  <PageInfo title="Chores" description="Create and assign household tasks, complete your chores and organize weekly rotations. Completed tasks earn Chore Points, with a bonus for meeting deadlines." />
</div>
<p class="lead mb-4">Manage household tasks.</p>

{#if data.environment === "DEMO" && households.length > 0}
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
          <div class="form-text" id="acting-member-help">Simulates a household member for chore self-assignment and completion.</div>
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
      <summary class="fw-semibold roomies-accent-text p-3">Add a chore</summary>
      <CreateChoreForm members={eligibleMembers} values={feedback?.values} action={`${actionQuery}/createChore`} {submitting} {enhanceMutation} />
    </details>
  {/key}

  <details class="card mb-4" open={Boolean(rotationsError)} aria-labelledby="weekly-rotations">
    <summary class="fw-semibold roomies-accent-text p-3" id="weekly-rotations">Recurring chores</summary>
    <div class="card-body border-top">
      {#if rotationsError}
        <p class="alert alert-warning mb-0" role="alert">{rotationsError}</p>
      {:else if rotations.length === 0}
        <p class="text-body-secondary mb-0">This household has no weekly rotations yet.</p>
      {:else}
        <div class="row row-cols-1 row-cols-lg-2 g-3">
          {#each rotations as rotation (rotation.id)}
            <div class="col">
              <article class="card card-body h-100 p-3">
                <div class="d-flex flex-wrap align-items-baseline justify-content-between gap-2 mb-1">
                  <h3 class="h6 text-break mb-0">{rotation.title}</h3>
                  <span class="badge {rotation.active ? 'text-bg-success' : 'text-bg-secondary'}">{rotation.active ? "Active" : "Inactive"}</span>
                </div>
                <p class="text-body-secondary mb-2">Every {weekdays[rotation.weekday]} · {rotation.points} {rotation.points === 1 ? "point" : "points"}</p>

                <div class="row g-2">
                  <dl class="col-sm-6 mb-0">
                    <dt>{rotation.currentChoreId ? "Scheduled date" : "Next scheduled date"}</dt>
                    <dd class="mb-1"><time datetime={rotation.nextDueDate}>{rotation.nextDueDate}</time></dd>
                    {#if rotation.active}
                      <dt>{rotation.currentChoreId ? "Next up after current" : "Next up"}</dt>
                      <dd class="text-break mb-0">{memberNames.get(rotation.nextMemberId) ?? "Unavailable member"}</dd>
                    {/if}
                  </dl>
                  <dl class="col-sm-6 mb-0">
                    <dt>Rotation order</dt>
                    <dd class="mb-0">
                      <ol class="mb-0 ps-4">
                        {#each rotation.orderedMemberIds as id (id)}
                          <li class="text-break">{memberNames.get(id) ?? "Unavailable member"}</li>
                        {/each}
                      </ol>
                    </dd>
                  </dl>
                </div>

                <p class="text-body-secondary text-break border-top pt-2 mt-2 mb-0">
                  {#if rotation.currentChore}
                    <span class="fw-semibold">Current occurrence</span> · {rotation.currentChore.title}
                    {#if rotation.currentChore.assignedMemberId}
                      · {memberNames.get(rotation.currentChore.assignedMemberId) ?? "Unavailable member"}
                    {/if}
                    <span class="badge {statusColors[rotation.currentChore.status] ?? 'text-bg-secondary'}">{rotation.currentChore.status}</span>
                  {:else if rotation.currentChoreId}
                    {rotation.currentChoreError ?? "Current occurrence details are unavailable."}
                  {:else}
                    No current assignment.
                  {/if}
                </p>
              </article>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </details>

  <h2 class="h5 mb-3">Household chores</h2>
  <nav class="d-flex flex-wrap gap-2 mb-3" aria-label="Filter chores" data-sveltekit-reset="false">
    {#each filters as option (option.value)}
      <a class="btn btn-sm {filter === option.value ? 'btn-roomies' : 'btn-outline-secondary'}"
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
            <div class="d-flex flex-wrap justify-content-end gap-1">
              {#if chore.rotationId}<span class="badge roomies-tint roomies-accent-text">Recurring</span>{/if}
              <span class="badge {statusColors[chore.status] ?? 'text-bg-secondary'}">{chore.status}</span>
            </div>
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

          {#if chore.status === "OPEN" && (!data.membership || !chore.rotationId)}
            <div class="d-flex flex-wrap align-items-center gap-2 mt-3">
              {#if !chore.rotationId && actingMemberId}
                <form method="post" action={`${actionQuery}/assignToMe`} use:enhance={enhanceMutation}>
                  <input type="hidden" name="choreId" value={chore.id} />
                  <button class="btn btn-sm btn-roomies" type="submit" disabled={submitting}
                    aria-label={`Assign to me: ${chore.title}`}>Assign to me</button>
                </form>
              {/if}
              <form class="d-flex flex-wrap align-items-center gap-2" method="post"
                action={`${actionQuery}/assignChore`} use:enhance={enhanceMutation}>
                <input type="hidden" name="choreId" value={chore.id} />
                <label class="visually-hidden" for={`assignee-${chore.id}`}>Member for {chore.title}</label>
                <select class="form-select form-select-sm w-auto mw-100" id={`assignee-${chore.id}`} name="memberId"
                  required disabled={eligibleMembers.length === 0}>
                  <option value="">{eligibleMembers.length ? "Select a member" : "No members available"}</option>
                  {#each eligibleMembers as member (member.id)}
                    <option value={member.id}>{member.name}</option>
                  {/each}
                </select>
                <button class="btn btn-sm btn-outline-roomies" type="submit" disabled={submitting || eligibleMembers.length === 0}
                  aria-label={`Assign ${chore.title}`}>Assign</button>
              </form>
            </div>
          {:else if chore.status === "ASSIGNED" && actingMemberId && actingMemberId === chore.assignedMemberId}
            <form class="mt-3" method="post" action={`${actionQuery}/completeChore`} use:enhance={enhanceMutation}>
              <input type="hidden" name="choreId" value={chore.id} />
              <button class="btn btn-sm btn-outline-roomies" type="submit" disabled={submitting}
                aria-label={`Complete ${chore.title}`}>Complete</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
    <ListPagination {pagination} label="Chore pages" showSinglePage
      hrefFor={(number) => viewQuery(householdId, filter, actingMemberId, number)} />
  {/if}
{/if}
