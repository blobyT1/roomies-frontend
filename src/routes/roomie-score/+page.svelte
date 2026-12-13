<script>
  import { navigating } from "$app/state";
  import PageInfo from "#lib/PageInfo.svelte";
  import RoomieScoreOverview from "#lib/RoomieScoreOverview.svelte";
  import { monthlyGoalKey } from "#lib/monthly-goals.js";
  import { roomieScoreParts } from "#lib/roomie-score-parts.js";

  let { data } = $props();
  let {
    households, householdId, members, memberId, householdError, memberError, scoreMonth, currentMonth,
    monthError, scores, scoreError, breakdown, breakdownError, nextDeadline, previousMonth, previousScore,
  } = $derived(data);
  let demo = $derived(data.environment === "DEMO");
  let loading = $derived(navigating.to?.route.id === "/roomie-score");
  let ownScore = $derived(scores.find((score) => score.memberId === memberId));
  let personalScore = $derived(breakdown ?? ownScore);
  let scoreScale = $derived(scores.reduce((highest, { totalScore }) => Math.max(highest, totalScore), 1));
  let goalKey = $derived(memberId ? monthlyGoalKey(data.environment, householdId, memberId) : "");
  let goal = $state(null);
  let goalTarget = $derived(goal?.key === goalKey ? goal.target : null);
  let currentMonthHref = $derived(`/roomie-score?${new URLSearchParams({
    householdId, ...(demo && memberId ? { memberId } : {}),
  })}`);

  const pointTypes = Object.fromEntries(roomieScoreParts.map((part) => [part.category, part]));
  const reasons = {
    CHORE_COMPLETED: "Chore erledigt",
    CHORE_ON_TIME: "Chore fristgerecht erledigt",
    SHOPPING_BOUGHT: "Artikel gekauft",
    PAYMENT_ON_TIME: "Ausgabenanteil fristgerecht bezahlt",
  };

  function formatDate(value) {
    const [year, month, day] = value.slice(0, 10).split("-");
    return `${day}.${month}.${year}`;
  }
</script>

<div class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Roomie Score</h1>
  <PageInfo title="Roomie Score" description="Sieh, wofür du Punkte gesammelt hast, setze dir ein Monatsziel und vergleiche die Beiträge in deiner WG." />
</div>
<p class="lead mb-4">Compare monthly scores in your household.</p>

{#if demo && households.length > 0}
  <div class="row g-3 mb-4">
    <form class="col-sm-6 col-lg-4" method="get">
      {#if scoreMonth !== currentMonth}<input type="hidden" name="month" value={scoreMonth} />{/if}
      <label class="form-label fw-semibold" for="score-household">Haushalt</label>
      <select class="form-select" id="score-household" name="householdId" value={householdId}
        onchange={(event) => event.currentTarget.form.requestSubmit()}>
        <option value="">Haushalt auswählen</option>
        {#each households as household (household.id)}
          <option value={household.id}>{household.name}</option>
        {/each}
      </select>
      <noscript><button class="btn btn-outline-roomies mt-2" type="submit">Haushalt anzeigen</button></noscript>
    </form>
    {#if householdId && members.length > 0}
      {#key householdId}
        <form class="col-sm-6 col-lg-4" method="get">
          <input type="hidden" name="householdId" value={householdId} />
          {#if scoreMonth !== currentMonth}<input type="hidden" name="month" value={scoreMonth} />{/if}
          <label class="form-label fw-semibold" for="score-member">Mitglied (Demo)</label>
          <select class="form-select" id="score-member" name="memberId" value={memberId}
            onchange={(event) => event.currentTarget.form.requestSubmit()}>
            <option value="">Mitglied auswählen</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
          <noscript><button class="btn btn-outline-roomies mt-2" type="submit">Mitglied anzeigen</button></noscript>
        </form>
      {/key}
    {/if}
  </div>
{/if}

{#if loading}<p class="text-body-secondary" role="status">Roomie Score wird geladen…</p>{/if}

{#if householdError}
  <p class="alert alert-warning" role="alert">{householdError}</p>
{:else if households.length === 0}
  <p class="text-body-secondary">Es sind noch keine Haushalte vorhanden.</p>
{:else if !householdId}
  <p class="text-body-secondary">Wähle einen Haushalt aus.</p>
{:else}
  <form method="get" class="d-flex flex-wrap align-items-end gap-2 mb-4">
    <input type="hidden" name="householdId" value={householdId} />
    {#if demo && memberId}<input type="hidden" name="memberId" value={memberId} />{/if}
    <div>
      <label class="form-label fw-semibold" for="score-month">Monat</label>
      <input class="form-control" type="month" id="score-month" name="month" value={scoreMonth} max={currentMonth} required />
    </div>
    <button class="btn btn-outline-roomies" type="submit">Monat anzeigen</button>
    {#if scoreMonth !== currentMonth || monthError}
      <a class="btn btn-outline-roomies" href={currentMonthHref}>Aktueller Monat</a>
    {/if}
  </form>
  {#if monthError}
    <p class="alert alert-warning" role="alert">{monthError}</p>
  {:else}
    <div hidden={loading}>
      <RoomieScoreOverview score={personalScore} rank={ownScore?.rank} month={scoreMonth}
        error={memberError}
        emptyMessage={memberId ? "" : members.length
          ? "Wähle ein Mitglied für die persönliche Übersicht aus." : "In diesem Haushalt gibt es noch keine Mitglieder."}
        goal={goalKey && scoreMonth === currentMonth ? { storageKey: goalKey, previousMonth, previousScore,
          nextDeadline: nextDeadline ? formatDate(nextDeadline) : "" } : null}
        onTargetChange={(target) => goal = { key: goalKey, target }} />
      <section class="card card-body mb-4" aria-labelledby="roomie-leaderboard">
        <h2 class="h5" id="roomie-leaderboard">Rangliste</h2>
        {#if scoreError}
          <p class="alert alert-warning mb-0" role="alert">{scoreError}</p>
        {:else if scores.length === 0}
          <p class="text-body-secondary mb-0">Für diesen Monat gibt es noch keine Rangliste.</p>
        {:else}
          {#if scores.every(({ totalScore }) => totalScore === 0)}
            <p class="text-body-secondary">Diesen Monat wurden noch keine Punkte gesammelt.</p>
          {/if}
          <div class="table-responsive">
            <table class="table align-middle mb-0">
              <caption class="visually-hidden">Roomie Scores für {scoreMonth}</caption>
              <thead>
                <tr>
                  <th scope="col">Rang</th>
                  <th scope="col">Mitglied</th>
                  <th scope="col">Gesamtpunkte</th>
                  {#each roomieScoreParts as { key, label, color } (key)}
                    <th scope="col" class="d-none d-md-table-cell"><span class="roomie-score-dot" style:background-color={color} aria-hidden="true"></span> {label}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each scores as score (score.memberId)}
                  {@const ownScore = score.memberId === memberId}
                  <tr class:own-score={ownScore}>
                    <td>{score.rank}</td>
                    <th scope="row">
                      {score.memberName}
                      {#if ownScore}<span class="badge roomies-tint roomies-accent-text">Du</span>{/if}
                      {#if score.monthlyWinner && score.totalScore > 0}
                        <span class="badge roomies-tint roomies-accent-text text-wrap">Monthly Winner</span>
                      {/if}
                      <details class="d-md-none mt-1 small fw-normal">
                        <summary class="roomies-accent-text">Punkteaufteilung</summary>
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
                        <span class="small d-block mt-1 roomies-accent-text fw-normal">Ziel {score.totalScore}/{goalTarget}</span>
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

      <section class="card card-body" aria-labelledby="score-breakdown">
        <h2 class="h5 mb-3" id="score-breakdown">Meine Punkteabrechnung</h2>
        {#if !memberId}
          <p class="text-body-secondary mb-0">Wähle ein Mitglied aus, um seine Buchungen zu sehen.</p>
        {:else if breakdownError}
          <p class="alert alert-warning mb-0" role="alert">{breakdownError}</p>
        {:else if breakdown}
          <p class="fw-semibold mb-2">{breakdown.totalScore} Punkte in diesem Monat</p>
          {#if breakdown.entries.length === 0}
            <p class="text-body-secondary mb-0">In diesem Monat gibt es noch keine Punktebuchungen.</p>
          {:else}
            <ul class="list-group list-group-flush">
              {#each breakdown.entries as entry (entry.id)}
                {@const type = pointTypes[entry.category]}
                <li class="list-group-item px-0 py-3 d-flex justify-content-between align-items-start gap-3">
                  <div class="text-break">
                    <strong class="d-block">{entry.title || "Aktivität"}</strong>
                    <div class="small text-body-secondary">
                      <time datetime={entry.occurredAt}>{formatDate(entry.occurredAt)} · {entry.occurredAt.slice(11, 16)}</time>
                      · {reasons[entry.reason] ?? type?.label ?? "Punktebuchung"}
                    </div>
                  </div>
                  <div class="text-end flex-shrink-0">
                    <span class="badge roomies-tint roomies-accent-text">{entry.points > 0 ? "+" : ""}{entry.points}</span>
                    {#if type}
                      <span class="d-block small text-body-secondary mt-1">
                        <span class="roomie-score-dot" style:background-color={type.color} aria-hidden="true"></span>{type.label}
                      </span>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </section>
    </div>
  {/if}
{/if}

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
