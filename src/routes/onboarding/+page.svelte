<script>
  import { enhance } from "$app/forms";
  import JoinCode from "#lib/JoinCode.svelte";
  import PageInfo from "#lib/PageInfo.svelte";

  let { data, form } = $props();
  let submitting = $state(false);

  function enhanceOnboarding({ cancel }) {
    if (submitting) return cancel();
    submitting = true;
    return async ({ update }) => {
      try {
        // The response is the only copy of the initial code. Refresh on Continue.
        await update({ navigate: false, refreshAll: false });
      } finally {
        submitting = false;
      }
    };
  }
</script>

{#snippet profileFields(operation)}
  {@const profile = form?.operation === operation ? form.values : data.profile}
  <div class="mb-3">
    <label class="form-label" for={`${operation}-display-name`}>Display name</label>
    <input class="form-control" id={`${operation}-display-name`} name="displayName"
      value={profile?.displayName ?? ""} autocomplete="name" maxlength="120" required />
  </div>
  <div class="mb-3">
    <label class="form-label" for={`${operation}-email`}>Email</label>
    <input class="form-control" id={`${operation}-email`} name="email" type="email"
      value={profile?.email ?? ""} autocomplete="email" maxlength="254" required />
  </div>
{/snippet}

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">{data.memberships.length ? "Add a household" : "Welcome to Roomies!"}</h1>
  <PageInfo title="Household Onboarding" description="Create a new shared flat or join an existing household with a Join Code. Creating a household makes you its admin." />
</div>
<p class="lead mb-4">Create a shared flat or join one with a Join Code.</p>

{#if form?.membership}
  <section class="card card-body" aria-label="New membership">
    <p class="alert alert-success" role="status">{form.success} <strong>{form.membership.householdName}</strong> · {form.membership.role}</p>
    {#if form.joinCode}
      {#key form.joinCode.code}<JoinCode joinCode={form.joinCode} />{/key}
    {/if}
    <a class="btn btn-roomies align-self-start" href={`/?householdId=${encodeURIComponent(form.membership.householdId)}`}>
      Continue to household dashboard
    </a>
  </section>
{:else}
  <div class="row g-4">
    <section class="col-md-6" aria-labelledby="create-household">
      <form class="card card-body h-100" method="post" action="?/create" use:enhance={enhanceOnboarding}>
        <h2 class="h5 mb-3" id="create-household">Create Household</h2>
        {#if form?.operation === "create" && form.error}<p class="alert alert-danger" role="alert">{form.error}</p>{/if}
        <div class="mb-3">
          <label class="form-label" for="new-household-name">Household name</label>
          <input class="form-control" id="new-household-name" name="name" maxlength="120"
            value={form?.operation === "create" ? form.values.name : ""} required />
        </div>
        <div class="mb-3">
          <label class="form-label" for="new-household-address">Address</label>
          <input class="form-control" id="new-household-address" name="address" maxlength="240"
            value={form?.operation === "create" ? form.values.address : ""} required />
        </div>
        <div class="mb-3">
          <label class="form-label" for="new-household-place">Place</label>
          <input class="form-control" id="new-household-place" name="place" maxlength="120"
            value={form?.operation === "create" ? form.values.place : ""} required />
        </div>
        {@render profileFields("create")}
        <button type="submit" class="btn btn-roomies align-self-start mt-auto" disabled={submitting}>Create Household</button>
      </form>
    </section>

    <section class="col-md-6" aria-labelledby="join-household">
      <form class="card card-body h-100" method="post" action="?/join" use:enhance={enhanceOnboarding}>
        <h2 class="h5 mb-3" id="join-household">Join Household</h2>
        {#if form?.operation === "join" && form.error}<p class="alert alert-danger" role="alert">{form.error}</p>{/if}
        <div class="mb-3">
          <label class="form-label" for="household-join-code">Join Code</label>
          <input class="form-control" id="household-join-code" name="joinCode" autocomplete="off" maxlength="128" required />
        </div>
        {@render profileFields("join")}
        <button type="submit" class="btn btn-roomies align-self-start" disabled={submitting}>Join Household</button>
      </form>
    </section>
  </div>
  {#if data.memberships.length}
    <a class="roomies-link d-inline-block mt-4" href="/">Back to dashboard</a>
  {/if}
{/if}
