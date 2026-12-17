<script>
  import { withAdminContext } from "#lib/admin-context.js";
  import { enhance } from "$app/forms";
  import ListPagination from "#lib/ListPagination.svelte";
  import PageInfo from "#lib/PageInfo.svelte";
  import { shoppingPointOptions } from "#lib/points.js";

  let { data, form } = $props();
  let { households, householdId, status, items, pagination, buyers, error, buyerError } = $derived(data);
  let buyerNames = $derived(new Map(buyers.map(({ id, name }) => [id, name])));
  let feedback = $derived(form?.householdId === householdId ? form : null);
  let actionQuery = $derived(`${withAdminContext(shoppingQuery(householdId, status,
    (pagination?.number ?? 0) + 1), data.adminContext)}&`);
  let submitting = $state(false);

  function shoppingQuery(householdId, status, pageNumber = 1) {
    const params = new URLSearchParams({ householdId });
    if (status === "BOUGHT") params.set("status", status);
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
  <h1 class="mb-0">Shopping List</h1>
  <PageInfo title="Shopping List" description="Add items your household needs and assign 1–5 Shopping Points. When an item is marked as bought, the buyer earns those points." />
</div>
<p class="lead mb-4">Keep track of shared groceries.</p>

{#if data.environment === "DEMO" && households.length > 0}
  <form class="col-sm-8 col-md-6 col-lg-4 mb-4" method="get">
    {#if status === "BOUGHT"}<input type="hidden" name="status" value="BOUGHT" />{/if}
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

{#if feedback?.success}
  <p class="alert alert-success" role="status">{feedback.success}</p>
{:else if feedback?.error && feedback.error !== error}
  <p class="alert alert-danger" role="alert">{feedback.error}</p>
{/if}

{#if householdId}
  {#key householdId}
    <details class="card mb-4" open={Boolean(feedback?.values)}>
      <summary class="fw-semibold roomies-accent-text p-3">Add an item</summary>
      <form class="card-body border-top d-flex flex-column" method="post" action={`${actionQuery}/createItem`} use:enhance={enhanceMutation}>
        <div class="row g-3 mb-3">
          <div class="col-sm-8">
            <label class="form-label" for="item-name">Name</label>
            <input class="form-control" id="item-name" name="name" value={feedback?.values?.name ?? ""} required />
          </div>
          <div class="col-sm-4">
            <label class="form-label" for="item-quantity">Quantity (optional)</label>
            <input class="form-control" id="item-quantity" name="quantity" value={feedback?.values?.quantity ?? ""} />
          </div>
          <div class="col-sm-4">
            <label class="form-label" for="item-points">Shopping Points</label>
            <select class="form-select" id="item-points" name="points" required
              value={shoppingPointOptions.includes(Number(feedback?.values?.points)) ? Number(feedback.values.points) : 1}>
              {#each shoppingPointOptions as points (points)}<option value={points}>{points}</option>{/each}
            </select>
          </div>
          <div class="col-12">
            <label class="form-label" for="item-notes">Notes (optional)</label>
            <textarea class="form-control" id="item-notes" name="notes" rows="2" value={feedback?.values?.notes ?? ""}></textarea>
          </div>
        </div>
        <button class="btn btn-roomies align-self-start" type="submit" disabled={submitting}>Add item</button>
      </form>
    </details>
  {/key}

  <nav class="d-flex flex-wrap gap-2 mb-3" aria-label="Filter shopping items by status" data-sveltekit-reset="false">
    {#each ["OPEN", "BOUGHT"] as filter (filter)}
      <a class="btn btn-sm {status === filter ? 'btn-roomies' : 'btn-outline-secondary'}"
        href={shoppingQuery(householdId, filter)} aria-current={status === filter ? "true" : undefined}>{filter}</a>
    {/each}
  </nav>
{/if}

{#if error}
  <p class="alert alert-warning" role="alert">{error}</p>
{:else if households.length === 0}
  <p class="text-body-secondary mb-0">No households are available.</p>
{:else if !householdId}
  <p class="text-body-secondary mb-0">Select a household to view its shopping list.</p>
{:else if items.length === 0}
  <p class="text-body-secondary mb-0">{status === "BOUGHT" ? "There are no bought items yet." : "There are no open items."}</p>
{:else}
  {#if buyerError}<p class="alert alert-warning" role="alert">{buyerError}</p>{/if}
  <ul class="list-group" aria-label="Shopping items">
    {#each items as item (item.id)}
      {@const bought = item.status === "BOUGHT"}
      <li class="list-group-item d-flex flex-wrap justify-content-between align-items-start gap-3 py-3">
        <div class="text-break">
          <strong class="d-block" class:text-decoration-line-through={bought}>{item.name}</strong>
          {#if item.quantity?.trim()}
            <div class="small text-body-secondary">Quantity {item.quantity}</div>
          {/if}
          {#if item.notes?.trim()}
            <div class="small text-body-secondary">{item.notes}</div>
          {/if}
          {#if item.points != null}
            <div class="small text-body-secondary">
              {item.points} {item.points === 1 ? "Shopping Point" : "Shopping Points"}{bought && item.boughtByMemberId && item.boughtAt && shoppingPointOptions.includes(item.points) ? " earned" : ""}
            </div>
          {/if}
          {#if bought}
            <div class="small text-body-secondary">
              {item.boughtByMemberId ? (buyerNames.has(item.boughtByMemberId) ? `Bought by ${buyerNames.get(item.boughtByMemberId)}` : "Buyer unavailable") : "Buyer not recorded"}
            </div>
          {/if}
        </div>
        <div class="d-flex flex-wrap justify-content-end align-items-center gap-2">
          <span class="badge {bought ? 'text-bg-success' : 'text-bg-secondary'}">{item.status}</span>
          {#if item.status === "OPEN"}
            <form class="d-flex flex-wrap align-items-end gap-2" method="post" action={`${actionQuery}/buyItem`} use:enhance={enhanceMutation}>
              <input type="hidden" name="itemId" value={item.id} />
              {#if data.environment === "DEMO"}
                <div>
                  <label class="form-label small mb-1" for={`buyer-${item.id}`}>Buyer</label>
                  <select class="form-select form-select-sm" id={`buyer-${item.id}`} name="memberId" disabled={submitting}>
                    <option value="">No buyer (no points)</option>
                    {#each buyers as buyer (buyer.id)}<option value={buyer.id}>{buyer.name}</option>{/each}
                  </select>
                </div>
              {/if}
              <button
                class="btn btn-sm btn-outline-roomies"
                type="submit"
                aria-label={`Mark as Bought — ${item.name}`}
                disabled={submitting}
              >Mark as Bought</button>
            </form>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
  <ListPagination {pagination} label="Shopping list pages" hrefFor={(number) => shoppingQuery(householdId, status, number)} />
{/if}
