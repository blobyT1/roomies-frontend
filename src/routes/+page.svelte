<script>
  import { navigating } from "$app/state";
  import MonthlyGoal from "#lib/MonthlyGoal.svelte";
  import PageInfo from "#lib/PageInfo.svelte";
  import { monthlyGoalKey } from "#lib/monthly-goals.js";
  import { roomieScoreParts } from "#lib/roomie-score-parts.js";
  import { formatAmount } from "./finances/amounts.js";

  let { data } = $props();
  let {
    households, householdId, members, memberId, chores, shoppingItems, payments,
    householdError, choreError, memberError, shoppingError, paymentError, roomieScore, scoreMonth, scoreError,
  } = $derived(data);
  let selectedMember = $derived(data.membership ? { name: data.membership.memberName } : members.find(({ id }) => id === memberId));
  let loading = $derived(navigating.to?.route.id === "/");
  let actorParams = $derived(data.membership ? {} : { actingMemberId: memberId });
  let goalMemberId = $derived(data.membership?.memberId ?? memberId);
  let choresHref = $derived(`/chores?${new URLSearchParams({ householdId, ...actorParams, status: "MINE" })}`);
  let shoppingHref = $derived(`/shopping?${new URLSearchParams({ householdId })}`);
  let financesHref = $derived(`/finances?${new URLSearchParams({ householdId, ...actorParams, filter: "my-debts" })}`);
  let scoresHref = $derived(`/members?${new URLSearchParams({
    householdId, ...(data.environment === "DEMO" && memberId ? { memberId } : {}),
  })}#roomie-leaderboard`);

  function formatDeadline(deadline) {
    const [year, month, day] = deadline.split("-");
    return `${day}.${month}.${year}`;
  }
</script>

{#snippet sectionHeading(id, title, href, linkLabel)}
  <div class="d-flex flex-wrap align-items-baseline gap-2 column-gap-3 mb-3">
    <h2 class="h5 mb-0" {id}>{title}</h2>
    <a class="roomies-link small" {href}>{linkLabel}</a>
  </div>
{/snippet}

{#if !data.user}
  <header class="roomies-intro rounded-3 p-4 p-md-5 mb-4">
    <div class="d-flex align-items-center gap-2 mb-2">
      <h1 class="display-5 fw-semibold mb-0">Welcome to Roomies!</h1>
      <PageInfo title="Welcome to Roomies" description="Choose Roomies to manage a real shared flat, or Roomies Demo to explore the application with test data." />
    </div>
    <p class="lead mb-0">Choose how you want to continue.</p>
  </header>
  {#if data.authMessage}
    <p class="alert alert-warning" role="alert">{data.authMessage}</p>
  {:else if data.needsReauthentication}
    <p class="alert alert-warning" role="alert">Deine Sitzung ist abgelaufen oder ungültig. Bitte melde dich erneut an.</p>
  {/if}
  <div class="row row-cols-1 row-cols-md-2 g-4">
    <div class="col">
      <section class="card h-100" aria-labelledby="real-entry">
        <div class="card-body d-flex flex-column align-items-start p-4 p-lg-5">
          <span class="roomies-tint roomies-accent-text d-inline-flex rounded-3 p-3 mb-3" aria-hidden="true">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="m3 10 9-7 9 7M5 9v11h14V9M10 20v-6h4v6" />
            </svg>
          </span>
          <h2 class="h3 mb-2" id="real-entry">Roomies</h2>
          <p class="text-body-secondary mb-4">For real shared flats</p>
          <div class="d-flex flex-wrap gap-2 mt-auto">
            <a class="btn btn-roomies" href="/login" data-sveltekit-reload data-sveltekit-preload-data="off">Login</a>
            <a class="btn btn-outline-roomies" href="/signup" data-sveltekit-reload data-sveltekit-preload-data="off">Sign Up</a>
          </div>
        </div>
      </section>
    </div>
    <div class="col">
      <section class="card h-100" aria-labelledby="demo-entry">
        <div class="card-body d-flex flex-column align-items-start p-4 p-lg-5">
          <span class="roomies-tint roomies-accent-text d-inline-flex rounded-3 p-3 mb-3" aria-hidden="true">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 3h6m-5 0v7l-5.5 8.3A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.7L14 10V3M8 15h8" />
            </svg>
          </span>
          <h2 class="h3 mb-2" id="demo-entry">Roomies Demo</h2>
          <p class="text-body-secondary mb-4">For development and testing</p>
          <a class="btn btn-outline-roomies mt-auto" href="/demo/unlock">Test Login</a>
        </div>
      </section>
    </div>
  </div>
{:else}
<header class="roomies-intro rounded-3 p-4 p-md-5 mb-4">
  <div class="d-flex align-items-center gap-2">
    <h1 class="display-5 fw-semibold text-break mb-0">
      {selectedMember && !loading ? `Hallo, ${selectedMember.name}` : "Roomies Dashboard"}
    </h1>
    <PageInfo title="Dashboard" description="See your personal overview, assigned chores, open payments and current monthly Roomie Score." />
  </div>
</header>

{#if data.environment === "DEMO" && households.length > 0}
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
  {:else}
    <section class="card card-body mb-4" aria-labelledby="roomie-score">
      {@render sectionHeading("roomie-score", "Roomie Score", scoresHref, "Zur Rangliste")}
      <p class="small text-body-secondary mb-2"><time datetime={scoreMonth}>{scoreMonth}</time></p>
      {#if scoreError}
        <p class="alert alert-warning mb-0" role="alert">{scoreError}</p>
      {:else if !selectedMember}
        <p class="text-body-secondary mb-0">Wähle ein Mitglied aus, um seinen Roomie Score zu sehen.</p>
      {:else if !roomieScore}
        <p class="text-body-secondary mb-0">Für dieses Mitglied liegt noch kein Roomie Score für diesen Monat vor.</p>
      {:else}
        {@const scale = Math.max(1, roomieScore.totalScore)}
        <div class="d-flex flex-wrap align-items-center gap-4">
          <div class="score-donut flex-shrink-0" class:score-donut-filled={roomieScore.totalScore > 0}
            style:--chore-share={`${100 * roomieScore.chorePoints / scale}%`}
            style:--shopping-share={`${100 * roomieScore.shoppingPoints / scale}%`}>
            <div class="score-donut-center">
              <strong class="h2 roomies-accent-text mb-0">{roomieScore.totalScore}</strong>
              <span class="small text-body-secondary">Gesamtpunkte</span>
            </div>
          </div>
          <div>
            <dl class="d-flex flex-wrap gap-3 gap-lg-4 mb-2">
              {#each roomieScoreParts as { key, label, color } (key)}
                <div>
                  <dt><span class="roomie-score-dot" style:background-color={color} aria-hidden="true"></span> {label}</dt>
                  <dd class="mb-0">{roomieScore[key]}</dd>
                </div>
              {/each}
            </dl>
            <span class="badge roomies-tint roomies-accent-text">Rang {roomieScore.rank}</span>
          </div>
        </div>
      {/if}
      {#if goalMemberId}
        {@const goalKey = monthlyGoalKey(data.environment, householdId, goalMemberId)}
        {#key `${goalKey}:${scoreMonth}`}
          <MonthlyGoal storageKey={goalKey} month={scoreMonth} score={scoreError ? null : (roomieScore?.totalScore ?? 0)}
            previousMonth={data.previousMonth} previousScore={data.previousScore}
            nextDeadline={chores[0]?.deadline ? formatDeadline(chores[0].deadline) : ""} />
        {/key}
      {/if}
    </section>
    {#if memberError}
      <p class="alert alert-warning" role="alert">{memberError}</p>
    {:else if members.length === 0}
      <p class="text-body-secondary">In diesem Haushalt gibt es noch keine Mitglieder.</p>
    {:else if !selectedMember}
      <p class="text-body-secondary">Wähle ein Mitglied aus, um seine Chores und offenen Zahlungen zu sehen.</p>
    {/if}

    <div class="row g-4">
      <div class="col-lg-6 d-flex flex-column gap-4">
        {#if selectedMember}
          <section aria-labelledby="chore-overview">
            {@render sectionHeading("chore-overview", "Deine zugewiesenen Chores", choresHref, "Go to Chores")}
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
        {/if}

        <section aria-labelledby="shopping-overview">
          {@render sectionHeading("shopping-overview", "Einkaufsliste des Haushalts", shoppingHref, "Go to Shopping List")}
          {#if shoppingError}
            <p class="alert alert-warning" role="alert">{shoppingError}</p>
          {:else if shoppingItems.length === 0}
            <p class="text-body-secondary">Es gibt keine offenen Artikel.</p>
          {:else}
            <ul class="list-group" aria-labelledby="shopping-overview">
              {#each shoppingItems as item (item.id)}
                <li class="list-group-item text-break px-3 py-3">
                  <strong>{item.name}</strong>
                  {#if item.quantity?.trim()}<span class="text-body-secondary ms-2">{item.quantity}</span>{/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </div>

      {#if selectedMember}
        <section class="col-lg-6" aria-labelledby="payment-overview">
          {@render sectionHeading("payment-overview", "Deine offenen Zahlungen", financesHref, "Go to Finances")}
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
                    {:else if payment.expenseError}
                      {payment.expenseError}
                    {:else}
                      Keine Frist hinterlegt
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    </div>
  {/if}
</div>
{/if}

<style>
  .score-donut {
    display: grid;
    place-items: center;
    width: 9rem;
    height: 9rem;
    border-radius: 50%;
    background: var(--roomie-score-track);
  }

  .score-donut-filled {
    background: conic-gradient(
      var(--roomie-score-chore) 0% var(--chore-share),
      var(--roomie-score-shopping) var(--chore-share) calc(var(--chore-share) + var(--shopping-share)),
      var(--roomie-score-reliability) calc(var(--chore-share) + var(--shopping-share)) 100%
    );
  }

  .score-donut-center {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    width: 75%;
    height: 75%;
    border-radius: 50%;
    background: var(--roomies-surface);
  }
</style>
