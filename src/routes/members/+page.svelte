<script>
  import { enhance } from "$app/forms";
  import { navigating, page } from "$app/state";

  let { data, form } = $props();
  let { households, householdId, members, error } = $derived(data);
  let feedback = $derived(form?.householdId === page.url.searchParams.get("householdId") ? form : null);
  let loading = $derived(navigating.to?.route.id === "/members");
  let submitting = $state(false);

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

<h1 class="mb-2">Members</h1>
<p class="lead mb-4">View your shared flat members.</p>

{#if households.length > 0}
  <form class="col-sm-8 col-md-6 col-lg-4 mb-4" method="get">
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

  {#if householdId}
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
          <li class="list-group-item d-flex justify-content-between align-items-start gap-3 py-3">
            <div class="text-break">
              <strong class="d-block">{member.name}</strong>
              <div class="small text-body-secondary">{member.email}</div>
            </div>
            <span class="badge {member.role === 'ADMIN' ? 'roomies-tint roomies-accent-text' : 'text-bg-secondary'}">{member.role}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
