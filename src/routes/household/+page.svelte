<script>
  import { enhance } from "$app/forms";
  import JoinCode from "#lib/JoinCode.svelte";
  import PageInfo from "#lib/PageInfo.svelte";

  let { data, form } = $props();
  let { households, householdId, error } = $derived(data);
  let selected = $derived(households.find((household) => household.id === householdId));
  let feedback = $derived(form?.householdId === householdId ? form : null);
  let action = $derived(householdId ? `${householdQuery(householdId)}&/createHousehold` : "?/createHousehold");
  let submitting = $state(false);

  function householdQuery(id) {
    return `?${new URLSearchParams({ householdId: id })}`;
  }

  function enhanceHouseholdForm({ cancel, action }) {
    if (submitting) {
      cancel();
      return;
    }

    submitting = true;
    return async ({ update }) => {
      try {
        await update({ navigate: false, refreshAll: !action.searchParams.has("/rotateJoinCode") });
      } finally {
        submitting = false;
      }
    };
  }
</script>

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Household</h1>
  <PageInfo title="Household" description="View and manage your shared flat. Admins can generate Join Codes to invite new Members, while all Members can view their household information." />
</div>
<p class="lead mb-4">{data.membership ? "View your household and membership." : "View and create households."}</p>

{#if feedback?.success}
  <div class="alert alert-success" role="status">
    {feedback.success}
    {#if feedback.createdHouseholdId}
      <a class="alert-link ms-2" href={`${householdQuery(feedback.createdHouseholdId)}#household-details`}>View new household</a>
    {/if}
  </div>
{:else if feedback?.error}
  <p class="alert alert-danger" role="alert">{feedback.error}</p>
{/if}

<div class="row g-4">
  {#if !data.membership}
  <section class="col-lg-6" aria-labelledby="households-heading">
    <div class="d-flex flex-wrap justify-content-between gap-2 mb-3">
      <h2 class="h5 mb-0" id="households-heading">Households</h2>
      <a class="roomies-link small d-lg-none" href="#add-household">Add a household</a>
    </div>
    {#if error}
      <p class="alert alert-warning" role="alert">{error}</p>
    {:else if households.length === 0}
      <p class="text-body-secondary">Add a household to get started.</p>
    {:else}
      <ul class="list-group">
        {#each households as household (household.id)}
          <li class="list-group-item p-0">
            <a class="d-block p-3 text-decoration-none {selected?.id === household.id ? 'roomies-tint roomies-accent-text' : 'text-body'}"
              href={`${householdQuery(household.id)}#household-details`} aria-current={selected?.id === household.id ? "true" : undefined}>
              <strong class="d-block text-break">{household.name}</strong>
              <span class="small text-body-secondary text-break">{household.address}, {household.place}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
  {/if}

  <div class={data.membership ? "col-lg-8" : "col-lg-6"}>
    {#if data.membership && error}<p class="alert alert-warning" role="alert">{error}</p>{/if}
    {#if selected}
      <section class="card card-body mb-4" aria-labelledby="household-details">
        <h2 class="h5 mb-3" id="household-details">Household details</h2>
        <dl class="row mb-3">
          <dt class="col-sm-4">Name</dt>
          <dd class="col-sm-8 text-break">{selected.name}</dd>
          <dt class="col-sm-4">Address</dt>
          <dd class="col-sm-8 text-break">{selected.address}</dd>
          <dt class="col-sm-4">Place</dt>
          <dd class="col-sm-8 text-break">{selected.place}</dd>
          {#if data.membership}
            <dt class="col-sm-4">Your role</dt>
            <dd class="col-sm-8"><span class="badge roomies-tint roomies-accent-text">{data.membership.role}</span></dd>
          {/if}
        </dl>
        <a class="btn btn-outline-roomies align-self-start" href={`/members${householdQuery(selected.id)}`}>View members</a>
      </section>
    {:else if !error && householdId}
      <p class="alert alert-warning" role="alert">This household is unavailable. Select another household.</p>
    {:else if households.length > 0}
      <p class="text-body-secondary">Select a household to view its details.</p>
    {/if}

    {#if data.membership && !data.adminContext}
      {#if data.membership.role === "ADMIN"}
        <section class="card card-body mb-4" aria-labelledby="invite-members">
          <h2 class="h5" id="invite-members">Invite members</h2>
          <p>Generate a new Join Code to share. Generating a new code invalidates the previous code.</p>
          {#if feedback?.joinCode}
            {#key feedback.joinCode.code}<JoinCode joinCode={feedback.joinCode} />{/key}
          {/if}
          <form method="post" action={`${householdQuery(householdId)}&/rotateJoinCode`} use:enhance={enhanceHouseholdForm}>
            <button type="submit" class="btn btn-outline-roomies" disabled={submitting}>Regenerate Join Code</button>
          </form>
        </section>
      {/if}
      <a class="btn btn-roomies" href="/onboarding">Create or join another household</a>
    {:else if !data.membership}
    <form class="card card-body" method="post" {action} use:enhance={enhanceHouseholdForm}>
      <h2 class="h5 mb-3" id="add-household">Add a household</h2>
      <div class="mb-3">
        <label class="form-label" for="household-name">Name</label>
        <input class="form-control" id="household-name" name="name" value={feedback?.values?.name ?? ""} required />
      </div>
      <div class="mb-3">
        <label class="form-label" for="household-address">Address</label>
        <input class="form-control" id="household-address" name="address" value={feedback?.values?.address ?? ""} required />
      </div>
      <div class="mb-3">
        <label class="form-label" for="household-place">Place</label>
        <input class="form-control" id="household-place" name="place" value={feedback?.values?.place ?? ""} required />
      </div>
      <button class="btn btn-roomies align-self-start" type="submit" disabled={submitting}>
        {submitting ? "Adding household…" : "Add household"}
      </button>
    </form>
    {/if}
  </div>
</div>
