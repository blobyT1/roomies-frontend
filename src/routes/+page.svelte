<script>
  import { navigating } from "$app/state";
  import { formatAmount } from "./finances/amounts.js";

  let { data } = $props();
  let {
    households, householdId, members, memberId, chores, payments,
    householdError, choreError, memberError, paymentError,
  } = $derived(data);
  let selectedMember = $derived(members.find(({ id }) => id === memberId));
  let loading = $derived(navigating.to?.route.id === "/");

  function formatDeadline(deadline) {
    const [year, month, day] = deadline.split("-");
    return `${day}.${month}.${year}`;
  }
</script>

<header class="roomies-intro rounded-3 p-4 p-md-5 mb-4">
  <h1 class="display-5 fw-semibold text-break mb-0">
    {selectedMember && !loading ? `Hallo, ${selectedMember.name}` : "Roomies Dashboard"}
  </h1>
</header>

{#if households.length > 0}
  <div class="row g-3 mb-4">
    <form class="col-sm-6 col-lg-4" method="get">
      <label class="form-label fw-semibold" for="household">Haushalt</label>
      <select class="form-select" id="household" name="householdId" value={householdId}
        onchange={(event) => event.currentTarget.form.requestSubmit()}>
        <option value="">Haushalt auswählen</option>
        {#each households as household (household.id)}
          <option value={household.id}>{household.name}</option>
        {/each}
      </select>
      <noscript><button class="btn btn-secondary mt-2" type="submit">Haushalt anzeigen</button></noscript>
    </form>

    {#if householdId && members.length > 0}
      {#key householdId}
        <form class="col-sm-6 col-lg-4" method="get" hidden={loading}>
          <input type="hidden" name="householdId" value={householdId} />
          <label class="form-label fw-semibold" for="member">Mitglied (Entwicklungsmodus)</label>
          <select class="form-select" id="member" name="memberId" value={memberId}
            onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">Mitglied auswählen</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <noscript><button class="btn btn-secondary mt-2" type="submit">Persönliche Übersicht anzeigen</button></noscript>
        </form>
      {/key}
    {/if}
  </div>
{/if}

{#if loading}<p class="text-body-secondary" role="status">Übersicht wird geladen…</p>{/if}

<div hidden={loading}>
  {#if householdError}
    <p class="alert alert-warning" role="alert">{householdError}</p>
  {:else if households.length === 0}
    <p class="text-body-secondary">Es sind noch keine Haushalte vorhanden.</p>
  {:else if !householdId}
    <p class="text-body-secondary">Wähle einen Haushalt aus.</p>
  {:else if memberError}
    <p class="alert alert-warning" role="alert">{memberError}</p>
  {:else if members.length === 0}
    <p class="text-body-secondary">In diesem Haushalt gibt es noch keine Mitglieder.</p>
  {:else if !selectedMember}
    <p class="text-body-secondary">Wähle ein Mitglied aus, um seine Chores und offenen Zahlungen zu sehen.</p>
  {:else}
    <div class="row g-4">
      <section class="col-lg-6" aria-labelledby="chore-overview">
        <h2 class="h5 mb-3" id="chore-overview">Deine zugewiesenen Chores</h2>
        {#if choreError}
          <p class="alert alert-warning" role="alert">{choreError}</p>
        {:else if chores.length === 0}
          <p class="text-body-secondary">Du hast keine zugewiesenen Chores.</p>
        {:else}
          <ul class="list-group" aria-labelledby="chore-overview">
            {#each chores as chore (chore.id)}
              <li class="list-group-item px-3 py-3">
                <strong class="d-block text-break">{chore.title}</strong>
                <div class="text-body-secondary">
                  {#if chore.deadline}
                    Fällig am <time datetime={chore.deadline}>{formatDeadline(chore.deadline)}</time>
                  {:else}
                    Keine Frist hinterlegt
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <section class="col-lg-6" aria-labelledby="payment-overview">
        <h2 class="h5 mb-3" id="payment-overview">Deine offenen Zahlungen</h2>
        {#if paymentError}
          <p class="alert alert-warning" role="alert">{paymentError}</p>
        {:else if payments.length === 0}
          <p class="text-body-secondary">Du hast keine offenen Zahlungen.</p>
        {:else}
          <ul class="list-group" aria-labelledby="payment-overview">
            {#each payments as payment (payment.id)}
              <li class="list-group-item px-3 py-3">
                <div class="d-flex flex-wrap justify-content-between column-gap-3">
                  <strong class="text-break">{payment.title ?? "Zahlungsanteil"}</strong>
                  <span class="fw-semibold text-break">{formatAmount(payment.amountShare)}</span>
                </div>
                <div class="text-body-secondary">
                  {#if payment.deadline}
                    Fällig am <time datetime={payment.deadline}>{formatDeadline(payment.deadline)}</time>
                  {:else if payment.expenseUnavailable}
                    Ausgabendetails derzeit nicht verfügbar
                  {:else}
                    Keine Frist hinterlegt
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  {/if}
</div>
