<script>
  import { onMount } from "svelte";
  import { goalForMonth, isGoalTarget, readMonthlyGoals, updateMonthlyGoal } from "#lib/monthly-goals.js";

  let { storageKey, month, score, previousMonth, previousScore, nextDeadline, onTargetChange } = $props();
  let ready = $state(false);
  let goals = $state([]);
  let inputTarget = $state();
  let feedback = $state("");
  let formError = $state("");
  let target = $derived(goalForMonth(goals, month));
  let previousTarget = $derived(goalForMonth(goals, previousMonth));
  let message = $derived(target && score !== null ? goalMessage(score, target) : "");

  onMount(() => {
    goals = readMonthlyGoals(storageKey);
    inputTarget = goalForMonth(goals, month) ?? undefined;
    onTargetChange?.(inputTarget ?? null);
    ready = true;
  });

  function goalMessage(points, target) {
    const remaining = target - points;
    if (remaining < 0) {
      const extra = -remaining;
      return `Monatsziel erreicht und um ${extra} ${extra === 1 ? "Punkt" : "Punkte"} übertroffen!`;
    }
    if (remaining === 0) return "Monatsziel erreicht! Danke für deinen Beitrag zur WG.";
    if (remaining <= 2) return `Noch ${remaining} ${remaining === 1 ? "Punkt" : "Punkte"} bis zu deinem Monatsziel!`;
    if (points === 0 && previousTarget && previousScore !== null && previousScore < previousTarget) {
      return `Letzten Monat hast du ${previousScore} von ${previousTarget} Punkten gesammelt. Diesen Monat kannst du neu starten.`;
    }
    if (nextDeadline) return `Deine nächste Chore ist am ${nextDeadline} fällig.`;
    return "Jeder Beitrag zur WG bringt dich deinem Monatsziel näher.";
  }

  function saveGoal(event) {
    event.preventDefault();
    feedback = "";
    formError = "";
    if (!isGoalTarget(inputTarget)) {
      formError = "Gib eine positive ganze Punktzahl ein.";
      return;
    }
    goals = updateMonthlyGoal(goals, month, inputTarget);
    onTargetChange?.(inputTarget);
    try {
      localStorage.setItem(storageKey, JSON.stringify(goals));
      feedback = "Monatsziel gespeichert.";
    } catch {
      formError = "Dein Ziel gilt für diese Ansicht. Der Browser konnte es nicht speichern.";
    }
  }
</script>

{#if ready}
  <div class="border-top mt-4 pt-3">
    <h3 class="h6 mb-2" id="monthly-goal">Dein Monatsziel</h3>
    {#if target && score !== null}
      <p class="fw-semibold mb-1">{score} von {target} Punkten</p>
      <div class="progress mb-2" role="progressbar" aria-labelledby="monthly-goal"
        aria-valuemin="0" aria-valuenow={Math.min(score, target)} aria-valuemax={target}
        aria-valuetext={`${score} von ${target} Punkten`}>
        <div class="progress-bar" style:width={`${100 * Math.min(score, target) / target}%`}></div>
      </div>
      <p class={score >= target ? "roomies-accent-text fw-semibold mb-3" : "text-body-secondary mb-3"}>{message}</p>
    {:else if target}
      <p class="text-body-secondary">Dein Fortschritt ist zurzeit nicht verfügbar.</p>
    {:else}
      <p class="text-body-secondary">Setz dir ein persönliches Punkteziel für deinen Roomie Score.</p>
    {/if}
    <form class="d-flex flex-wrap align-items-end gap-2" onsubmit={saveGoal}>
      <div>
        <label class="form-label small mb-1" for="monthly-goal-target">Ziel in Punkten</label>
        <input class="form-control form-control-sm" id="monthly-goal-target" type="number" min="1"
          max={Number.MAX_SAFE_INTEGER} step="1" required bind:value={inputTarget} />
      </div>
      <button class="btn btn-sm btn-outline-roomies" type="submit">Ziel speichern</button>
    </form>
    {#if formError}<p class="small text-danger-emphasis mb-0 mt-2" role="alert">{formError}</p>{/if}
    {#if feedback}<p class="small text-body-secondary mb-0 mt-2" role="status">{feedback}</p>{/if}
  </div>
{/if}

<style>
  .progress {
    --bs-progress-bg: var(--roomie-score-track);
    --bs-progress-bar-bg: var(--roomies-action);
    --bs-progress-height: 0.6rem;
  }

  input {
    width: 8rem;
  }
</style>
