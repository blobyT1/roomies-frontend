<script>
  import { enhance } from "$app/forms";
  import { amountPattern, formatCents, parseExpenseAmount } from "./amounts.js";

  let { members, recorderName, values = {}, action, submitting, enhanceMutation } = $props();
  let draftAmount = $state(null);
  let draftMemberIds = $state(null);
  let amount = $derived(draftAmount ?? values.amount ?? "");
  let memberIds = $derived(draftMemberIds ?? values.memberIds ?? []);

  let preview = $derived.by(() => {
    const parsed = parseExpenseAmount(amount.trim());
    // The form submits checked boxes in display order, which is also the backend's remainder order.
    const participants = members.filter(({ id }) => memberIds.includes(id));
    if (!parsed || participants.length === 0) return [];

    const count = BigInt(participants.length);
    const base = parsed.cents / count;
    const remainder = Number(parsed.cents % count);
    return participants.map((member, index) => ({
      ...member,
      cents: base + (index < remainder ? 1n : 0n),
    }));
  });

  function toggleMember(id, checked) {
    draftMemberIds = checked ? [...memberIds, id] : memberIds.filter((memberId) => memberId !== id);
  }
</script>

<form class="card-body border-top d-flex flex-column" method="post" {action} use:enhance={enhanceMutation}
  onreset={() => { draftAmount = ""; draftMemberIds = []; }}>
  <div class="row g-3 mb-3">
    <div class="col-md-8">
      <label class="form-label" for="expense-title">Title</label>
      <input class="form-control" id="expense-title" name="title" value={values.title ?? ""} required />
    </div>
    <div class="col-md-4">
      <label class="form-label" for="expense-amount">Amount (CHF)</label>
      <input class="form-control" id="expense-amount" name="amount" inputmode="decimal"
        pattern={amountPattern.source} title="Enter an amount with up to two decimal places"
        value={amount} oninput={(event) => draftAmount = event.currentTarget.value} required />
    </div>
    <div class="col-sm-6 col-lg-4">
      <label class="form-label" for="expense-date">Date</label>
      <input class="form-control" id="expense-date" name="date" type="date" max="9999-12-31"
        value={values.date ?? ""} required />
    </div>
    <div class="col-sm-6 col-lg-4">
      <label class="form-label" for="expense-deadline">Deadline (optional)</label>
      <input class="form-control" id="expense-deadline" name="deadline" type="date" max="9999-12-31"
        value={values.deadline ?? ""} />
    </div>
    <div class="col-lg-4">
      {#if recorderName !== undefined}
        <p class="mb-1">Created by</p>
        <p class="fw-semibold text-break mb-0">{recorderName}</p>
      {:else}
        <label class="form-label" for="expense-recorder">Created by</label>
        <select class="form-select" id="expense-recorder" name="createdByMemberId" value={values.createdByMemberId ?? ""} required>
          <option value="">Select who recorded the expense</option>
          {#each members as member (member.id)}
            <option value={member.id}>{member.name}</option>
          {/each}
        </select>
      {/if}
    </div>
    <div class="col-12">
      <label class="form-label" for="expense-notes">Notes (optional)</label>
      <textarea class="form-control" id="expense-notes" name="notes" rows="2" value={values.notes ?? ""}></textarea>
    </div>
  </div>

  <fieldset class="mb-3" aria-describedby="participants-help">
    <legend class="h6 mb-1">Participants</legend>
    <p class="form-text mt-0 mb-2" id="participants-help">Select at least one member to share the expense.</p>
    <div class="d-flex flex-wrap gap-3">
      {#each members as member (member.id)}
        <label class="form-check mb-0">
          <input class="form-check-input" type="checkbox" name="memberIds" value={member.id}
            checked={memberIds.includes(member.id)} onchange={(event) => toggleMember(member.id, event.currentTarget.checked)} />
          <span class="form-check-label text-break">{member.name}</span>
        </label>
      {/each}
    </div>
  </fieldset>

  <div aria-live="polite">
    {#if preview.length > 0}
      <div class="roomies-tint rounded-2 p-3 mb-3">
        <h3 class="h6 mb-2">Estimated equal split</h3>
        <ul class="list-unstyled small mb-2">
          {#each preview as participant (participant.id)}
            <li class="d-flex flex-wrap justify-content-between column-gap-2">
              <span class="text-break">{participant.name}</span>
              <span>{formatCents(participant.cents)}</span>
            </li>
          {/each}
        </ul>
        <p class="form-text mb-0">The backend calculates the final shares.</p>
      </div>
    {/if}
  </div>

  <button class="btn btn-roomies align-self-start" type="submit" disabled={submitting}>Add expense</button>
</form>
