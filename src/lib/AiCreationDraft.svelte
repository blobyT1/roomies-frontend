<script>
  import { onDestroy } from "svelte";
  import { invalidateAll } from "$app/navigation";
  import { withAdminContext } from "./admin-context.js";
  import { draftFieldLabels, draftLabels, validateDraft } from "./ai-drafts.js";
  import { chorePointOptions, shoppingPointOptions } from "./points.js";
  import { amountPattern, formatCents, parseExpenseAmount, previewSplit } from "../routes/finances/amounts.js";

  let { householdId, adminContext } = $props();
  const id = $props.id();
  let type = $state("CHORE");
  let instruction = $state("");
  let preview = $state(null);
  let values = $state({});
  let generating = $state(false);
  let saving = $state(false);
  let error = $state("");
  let success = $state("");
  let blocked = $state(false);
  let request;
  let disposed = false;

  const nameField = $derived(type === "SHOPPING" ? "name" : "title");
  const pointOptions = $derived(type === "CHORE" ? chorePointOptions : shoppingPointOptions);
  const validation = $derived(preview && validateDraft(type, values, preview.members, preview.verifiedCreator));
  const split = $derived.by(() => {
    if (type !== "EXPENSE" || !preview) return [];
    const parsed = parseExpenseAmount(values.amount.trim());
    if (!parsed) return [];
    const participants = values.memberIds.map((id) => preview.members.find((member) => member.id === id));
    const shares = previewSplit(parsed.cents, participants.length);
    return participants.map((member, index) => ({ ...member, cents: shares[index] }));
  });

  onDestroy(() => {
    disposed = true;
    request?.abort();
  });

  async function post(path, body, signal) {
    const response = await fetch(withAdminContext(path, adminContext), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
    });
    return { response, data: await response.json().catch(() => null) };
  }

  async function generate(event) {
    event.preventDefault();
    if (generating || preview || !instruction.trim()) return;
    generating = true;
    success = "";
    error = "";
    request = new AbortController();
    try {
      const { response, data } = await post("/api/ai/drafts", { householdId, type, instruction }, request.signal);
      if (disposed) return;
      if (!response.ok || !data?.draftId) {
        error = data?.error ?? "Der Entwurf konnte nicht geladen werden.";
        return;
      }
      const { draft, members } = data;
      values = {
        title: draft.title ?? "", name: draft.name ?? "", notes: draft.notes ?? "", quantity: draft.quantity ?? "",
        points: draft.points ?? "", deadline: draft.deadline ?? "", date: draft.date ?? "", amount: draft.amount ?? "",
        createdByMemberId: data.verifiedCreator ?? "", memberIds: members
          .map(({ id }) => id).filter((id) => draft.memberIds?.includes(id)),
      };
      preview = data;
    } catch {
      if (!disposed) error = "Der Entwurf konnte nicht geladen werden.";
    } finally {
      if (!disposed) generating = false;
      request = undefined;
    }
  }

  function cancel() {
    if (saving) return;
    preview = null;
    values = {};
    blocked = false;
    error = "";
  }

  async function confirm(event) {
    event.preventDefault();
    if (saving || blocked || !preview || validation.missingFields.length) return;
    saving = true;
    error = "";
    try {
      const { response, data } = await post("/api/ai/drafts/confirm", {
        householdId, type, draftId: preview.draftId, draft: values,
      });
      if (disposed) return;
      if (response.status !== 201 || !data?.success) {
        blocked = data?.blocked === true || data == null;
        error = data?.error ?? "Der Speicherstatus ist unklar. Prüfe zuerst die Liste.";
        return;
      }
      success = data.success;
      preview = null;
      values = {};
      instruction = "";
      void invalidateAll().catch(() => {});
    } catch {
      if (!disposed) {
        blocked = true;
        error = "Der Speicherstatus ist unklar. Prüfe zuerst die Liste, bevor du einen neuen Entwurf erstellst.";
      }
    } finally {
      if (!disposed) saving = false;
    }
  }
</script>

<div class="flex-grow-1 overflow-y-auto p-3">
  {#if success}<p class="alert alert-success py-2" role="status">{success}</p>{/if}
  {#if error}<p class="alert alert-warning py-2" role="alert">{error}</p>{/if}

  {#if !preview}
    <form onsubmit={generate}>
      <label class="form-label" for={id + "-type"}>Was möchtest du erstellen?</label>
      <select class="form-select mb-3" id={id + "-type"} bind:value={type} disabled={generating}>
        {#each Object.entries(draftLabels) as [key, label] (key)}
          <option value={key}>{label}</option>
        {/each}
      </select>
      <label class="form-label" for={id + "-instruction"}>Beschreibung</label>
      <textarea class="form-control mb-3" id={id + "-instruction"} rows="3" maxlength="2000" required
        bind:value={instruction} disabled={generating}></textarea>
      <button class="btn btn-roomies" type="submit" disabled={generating || !instruction.trim()}>
        {generating ? "Entwurf wird erstellt …" : "Entwurf erstellen"}
      </button>
    </form>
  {:else}
    <form onsubmit={confirm}>
      <h3 class="h6 mb-2">Entwurf für {draftLabels[type]}</h3>
      <p class="small text-body-secondary">Prüfe die Felder, bevor du den Entwurf bestätigst.</p>
      {#if preview.messages.length}
        <ul class="small ps-3">{#each preview.messages as message}<li>{message}</li>{/each}</ul>
      {/if}
      {#if validation.missingFields.length}
        <p class="small" aria-live="polite">
          Bitte ergänzen oder prüfen: {validation.missingFields.map((key) => draftFieldLabels[key]).join(", ")}.
        </p>
      {/if}
      <fieldset disabled={saving}>
        <div class="mb-3">
          <label for={id + "-name"} class="form-label">{draftFieldLabels[nameField]}</label>
          <input id={id + "-name"} class="form-control" required maxlength="120" bind:value={values[nameField]} />
        </div>
        {#if type === "SHOPPING"}
          <div class="mb-3">
            <label for={id + "-quantity"} class="form-label">Menge (optional)</label>
            <input id={id + "-quantity"} class="form-control" maxlength="80" bind:value={values.quantity} />
          </div>
        {/if}
        {#if type !== "EXPENSE"}
          <div class="mb-3">
            <label for={id + "-points"} class="form-label">Punkte</label>
            <select id={id + "-points"} class="form-select" required bind:value={values.points}>
              <option value="">Punkte auswählen</option>
              {#each pointOptions as points (points)}<option value={points}>{points}</option>{/each}
            </select>
          </div>
        {/if}
        {#if type === "EXPENSE"}
          <div class="row g-2 mb-3">
            <div class="col-sm-6">
              <label for={id + "-amount"} class="form-label">Betrag (CHF)</label>
              <input id={id + "-amount"} class="form-control" inputmode="decimal" required maxlength="32"
                pattern={amountPattern.source} bind:value={values.amount} />
            </div>
            <div class="col-sm-6">
              <label for={id + "-date"} class="form-label">Datum</label>
              <input id={id + "-date"} class="form-control" type="date" required max="9999-12-31" bind:value={values.date} />
              {#if !values.date && preview.draft.suggestedDate}
                <button type="button" class="btn btn-sm btn-outline-roomies mt-2"
                  onclick={() => values.date = preview.draft.suggestedDate}>
                  Heute übernehmen ({preview.draft.suggestedDate})
                </button>
              {/if}
            </div>
          </div>
        {/if}
        {#if type !== "SHOPPING"}
          <div class="mb-3">
            <label for={id + "-deadline"} class="form-label">
              Fälligkeit{type === "EXPENSE" ? " (optional)" : ""}
            </label>
            <input id={id + "-deadline"} class="form-control" type="date" required={type === "CHORE"}
              max="9999-12-31" bind:value={values.deadline} />
          </div>
        {/if}
        <div class="mb-3">
          <label for={id + "-notes"} class="form-label">Notizen (optional)</label>
          <textarea id={id + "-notes"} class="form-control" rows="2" maxlength="1000" bind:value={values.notes}></textarea>
        </div>
        {#if type === "EXPENSE"}
          <div class="mb-3">
            {#if preview.verifiedCreator}
              <p class="mb-0">Erfasst von {preview.members.find(({ id }) => id === preview.verifiedCreator)?.name ?? "dir"}</p>
            {:else}
              <label for={id + "-creator"} class="form-label">Erfasst von</label>
              <select id={id + "-creator"} class="form-select" required bind:value={values.createdByMemberId}>
                <option value="">WG-Mitglied auswählen</option>
                {#each preview.members as member (member.id)}<option value={member.id}>{member.name}</option>{/each}
              </select>
            {/if}
          </div>
          <fieldset class="mb-3">
            <legend class="h6">Beteiligte</legend>
            {#each preview.members as member (member.id)}
              <label class="form-check">
                <input class="form-check-input" type="checkbox" value={member.id} bind:group={values.memberIds} />
                <span class="form-check-label">{member.name}</span>
              </label>
            {/each}
          </fieldset>
          {#if split.length}
            <div class="roomies-tint rounded-2 p-2 mb-3">
              <h4 class="h6">Voraussichtliche Aufteilung</h4>
              <ul class="list-unstyled mb-0">
                {#each split as member (member.id)}
                  <li class="d-flex justify-content-between gap-2"><span>{member.name}</span>{formatCents(member.cents)}</li>
                {/each}
              </ul>
            </div>
          {/if}
        {/if}
      </fieldset>
      <div class="d-flex flex-wrap gap-2">
        <button class="btn btn-outline-roomies" type="button" onclick={cancel} disabled={saving}>Abbrechen</button>
        <button class="btn btn-roomies" type="submit" disabled={saving || blocked || validation.missingFields.length > 0}>
          {saving ? "Wird gespeichert …" : "Bestätigen und erstellen"}
        </button>
      </div>
    </form>
  {/if}
</div>
