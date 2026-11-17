<script>
  let { data } = $props();
  let { households, householdId, items, error } = $derived(data);
</script>

<h1 class="mb-2">Shopping List</h1>
<p class="lead mb-4">Keep track of shared groceries.</p>

{#if households.length > 0}
  <form class="col-sm-8 col-md-6 col-lg-4 mb-4" method="get">
    <label class="form-label fw-semibold" for="household">Household</label>
    <select
      class="form-select"
      id="household"
      name="householdId"
      value={householdId}
      onchange={(event) => event.currentTarget.form.requestSubmit()}
    >
      <option value="">Select a household</option>
      {#each households as household (household.id)}
        <option value={household.id}>{household.name}</option>
      {/each}
    </select>
    <noscript>
      <button class="btn btn-secondary mt-2" type="submit">Show shopping list</button>
    </noscript>
  </form>
{/if}

{#if error}
  <p class="alert alert-warning" role="alert">{error}</p>
{:else if households.length === 0}
  <p class="text-body-secondary mb-0">No households are available.</p>
{:else if !householdId}
  <p class="text-body-secondary mb-0">Select a household to view its shopping list.</p>
{:else if items.length === 0}
  <p class="text-body-secondary mb-0">This household has no shopping items yet.</p>
{:else}
  <ul class="list-group" aria-label="Shopping items">
    {#each items as item (item.id)}
      {@const bought = item.status === "BOUGHT"}
      <li class="list-group-item d-flex justify-content-between align-items-start gap-3 py-3">
        <div class="text-break">
          <strong class="d-block" class:text-decoration-line-through={bought}>{item.name}</strong>
          {#if item.quantity?.trim()}
            <div class="small text-body-secondary">Quantity {item.quantity}</div>
          {/if}
          {#if item.notes?.trim()}
            <div class="small text-body-secondary">{item.notes}</div>
          {/if}
        </div>
        <span class="badge {bought ? 'text-bg-success' : 'text-bg-secondary'}">{item.status}</span>
      </li>
    {/each}
  </ul>
{/if}
