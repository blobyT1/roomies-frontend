<script>
  import { enhance } from "$app/forms";
  import { chorePointOptions } from "#lib/points.js";
  import { weekdays } from "./weekdays.js";

  let { members, values = {}, action, submitting, enhanceMutation } = $props();
  let draftRecurrence = $state(null);
  let draftMemberIds = $state(null);
  let recurrence = $derived(draftRecurrence ?? (values.recurrence === "weekly" ? "weekly" : "one-time"));
  let weekly = $derived(recurrence === "weekly");
  let memberNames = $derived(new Map(members.map(({ id, name }) => [id, name])));
  let memberIds = $derived([...new Set(draftMemberIds ?? values.memberIds ?? [])].filter((id) => memberNames.has(id)));

  function toggleMember(id, checked) {
    draftMemberIds = checked ? [...memberIds, id] : memberIds.filter((memberId) => memberId !== id);
  }
</script>

<form class="card-body border-top d-flex flex-column" method="post" {action} use:enhance={enhanceMutation}
  onreset={() => { draftRecurrence = "one-time"; draftMemberIds = []; }}>
  <div class="row g-3 mb-3">
    <div class="col-md-6 col-lg-4">
      <label class="form-label" for="chore-recurrence">Recurrence</label>
      <select class="form-select" id="chore-recurrence" name="recurrence" value={recurrence}
        onchange={(event) => draftRecurrence = event.currentTarget.value}>
        <option value="one-time">One-time</option>
        <option value="weekly">Recurring weekly</option>
      </select>
      <noscript><p class="form-text mb-0">Weekly rotation setup requires JavaScript.</p></noscript>
    </div>
    <div class="col-md-6 col-lg-8">
      <label class="form-label" for="chore-title">Title</label>
      <input class="form-control" id="chore-title" name="title" value={values.title ?? ""} required />
    </div>
    <div class="col-sm-6 col-lg-3">
      <label class="form-label" for="chore-points">Points</label>
      <select class="form-select" id="chore-points" name="points"
        value={chorePointOptions.includes(Number(values.points)) ? Number(values.points) : 1} required>
        {#each chorePointOptions as points (points)}<option value={points}>{points}</option>{/each}
      </select>
    </div>
    <div class="col-sm-6 col-lg-3" hidden={weekly}>
      <label class="form-label" for="chore-deadline">Deadline</label>
      <input class="form-control" id="chore-deadline" name="deadline" type="date" max="9999-12-31"
        value={values.deadline ?? ""} disabled={weekly} required={!weekly} />
    </div>
    {#if weekly}
      <div class="col-sm-6 col-lg-4">
        <label class="form-label" for="chore-weekday">Weekday</label>
        <select class="form-select" id="chore-weekday" name="weekday" value={values.weekday ?? ""} required>
          <option value="">Select a weekday</option>
          {#each Object.entries(weekdays) as [value, label] (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
      </div>
    {/if}
    <div class="col-12">
      <label class="form-label" for="chore-notes">Notes (optional)</label>
      <textarea class="form-control" id="chore-notes" name="notes" rows="2" value={values.notes ?? ""}></textarea>
    </div>
  </div>

  {#if weekly}
    <p class="text-body-secondary">The chore recurs on the chosen weekday after the previous occurrence is completed.</p>
    <fieldset class="mb-3" aria-describedby="rotation-members-help">
      <legend class="h6 mb-1">Rotation members</legend>
      {#if members.length < 2}
        <p class="form-text mt-0 mb-0" id="rotation-members-help">This household needs at least two members to create a rotation.</p>
      {:else}
        <p class="form-text mt-0 mb-2" id="rotation-members-help">Select at least two members in the order they should take turns.</p>
        <div class="d-flex flex-wrap gap-3">
          {#each members as { id, name } (id)}
            <label class="form-check mb-0">
              <input type="checkbox" class="form-check-input" checked={memberIds.includes(id)}
                onchange={(event) => toggleMember(id, event.currentTarget.checked)} />
              <span class="form-check-label text-break">{name}</span>
            </label>
          {/each}
        </div>
        <div aria-live="polite">
          {#if memberIds.length > 0}
            <p class="fw-semibold mt-3 mb-1" id="draft-rotation-order">Rotation order</p>
            <ol class="mb-0 ps-4" aria-labelledby="draft-rotation-order">
              {#each memberIds as id (id)}
                <li class="text-break">{memberNames.get(id)}</li>
              {/each}
            </ol>
          {/if}
        </div>
        {#each memberIds as id (id)}
          <input type="hidden" name="memberIds" value={id} />
        {/each}
      {/if}
    </fieldset>
  {/if}

  <button class="btn btn-roomies align-self-start" type="submit" disabled={submitting || (weekly && members.length < 2)}>
    {weekly ? "Add weekly rotation" : "Add chore"}
  </button>
</form>
