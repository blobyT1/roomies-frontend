<script>
  import MonthlyGoal from "#lib/MonthlyGoal.svelte";
  import { roomieScoreParts } from "#lib/roomie-score-parts.js";

  let { score, rank, month, href, error, emptyMessage, goal, onTargetChange } = $props();
</script>

<section class="card card-body mb-4" aria-labelledby="roomie-score">
  <div class="d-flex flex-wrap align-items-baseline gap-2 column-gap-3 mb-3">
    <h2 class="h5 mb-0" id="roomie-score">{href ? "Roomie Score" : "Deine Punkte"}</h2>
    {#if href}<a class="roomies-link small" {href}>Zum Roomie Score</a>{/if}
  </div>
  {#if href && month}
    <p class="small text-body-secondary mb-2"><time datetime={month}>{month}</time></p>
  {/if}
  {#if error}
    <p class="alert alert-warning mb-0" role="alert">{error}</p>
  {:else if emptyMessage}
    <p class="text-body-secondary mb-0">{emptyMessage}</p>
  {:else if !score}
    <p class="alert alert-warning mb-0" role="alert">Dein Roomie Score konnte nicht geladen werden.</p>
  {:else}
    {@const scale = Math.max(1, score.totalScore)}
    <div class="d-flex flex-wrap align-items-center gap-4">
      <div class="score-donut flex-shrink-0" class:score-donut-filled={score.totalScore > 0}
        style:--chore-share={`${100 * score.chorePoints / scale}%`}
        style:--shopping-share={`${100 * score.shoppingPoints / scale}%`}>
        <div class="score-donut-center">
          <strong class="h2 roomies-accent-text mb-0">{score.totalScore}</strong>
          <span class="small text-body-secondary">Gesamtpunkte</span>
        </div>
      </div>
      <div>
        <dl class="d-flex flex-wrap gap-3 gap-lg-4 mb-2">
          {#each roomieScoreParts as { key, label, color } (key)}
            <div>
              <dt><span class="roomie-score-dot" style:background-color={color} aria-hidden="true"></span> {label}</dt>
              <dd class="mb-0">{score[key]}</dd>
            </div>
          {/each}
        </dl>
        {#if rank}<span class="badge roomies-tint roomies-accent-text">Rang {rank}</span>{/if}
      </div>
    </div>
  {/if}
  {#if goal}
    {#key `${goal.storageKey}:${month}`}
      <MonthlyGoal {...goal} {month} score={score?.totalScore ?? null} {onTargetChange} />
    {/key}
  {/if}
</section>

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
