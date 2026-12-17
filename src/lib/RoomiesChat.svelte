<script>
  import { withAdminContext } from "./admin-context.js";
  import { onDestroy, tick } from "svelte";
  import AiCreationDraft from "./AiCreationDraft.svelte";

  let { householdId, adminContext } = $props();
  const id = $props.id();
  const examples = [
    "Welche Aufgaben sind noch offen?",
    "Was fehlt auf der Einkaufsliste?",
    "Welche Ausgabenanteile sind noch offen?",
  ];
  const unavailable = "Der Chat konnte keine Antwort laden. Versuche es erneut.";
  let messages = $state([]);
  let creating = $state(false);
  let draft = $state("");
  let pending = $state(false);
  let failure = $state("");
  let failedMessage = $state("");
  let conversationId;
  let activeRequest;
  let dialog;
  let launcher;
  let composer;
  let transcript;

  onDestroy(() => activeRequest?.abort());

  async function scrollToLatest() {
    await tick();
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }

  function showChat() {
    dialog.showModal();
    composer?.focus();
    void scrollToLatest();
  }

  async function send(value, retry = false) {
    const message = value.trim();
    if (!message || message.length > 2000 || pending) return;

    const controller = new AbortController();
    activeRequest = controller;
    pending = true;
    failure = "";
    failedMessage = "";
    if (!retry) {
      messages.push({ role: "user", content: message });
      draft = "";
    }
    composer?.focus();
    void scrollToLatest();

    try {
      conversationId ??= crypto.randomUUID();
      const response = await fetch(withAdminContext("/api/ai/chat", adminContext), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ householdId, conversationId, message }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.ok && typeof result?.reply === "string" && result.reply.trim()) {
        messages.push({ role: "assistant", content: result.reply });
      } else {
        failure = !response.ok && typeof result?.error === "string" ? result.error : unavailable;
        failedMessage = message;
      }
    } catch {
      if (controller.signal.aborted) return;
      failure = unavailable;
      failedMessage = message;
    } finally {
      if (!controller.signal.aborted) {
        activeRequest = undefined;
        pending = false;
        void scrollToLatest();
      }
    }
  }
</script>

<button type="button" class="chat-launcher btn btn-roomies rounded-pill shadow" aria-haspopup="dialog"
  aria-controls={id} bind:this={launcher} onclick={showChat}>
  Roomies Chat
</button>

<dialog {id} class="chat-panel rounded-3 shadow" aria-labelledby={`${id}-title`} bind:this={dialog}
  onclose={() => launcher?.focus()}>
  <header class="d-flex justify-content-between align-items-center gap-3 p-3 border-bottom">
    <h2 id={`${id}-title`} class="h5 roomies-accent-text mb-0">Roomies Chat</h2>
    <form method="dialog">
      <button class="btn btn-sm btn-outline-roomies" type="submit">Schliessen</button>
    </form>
  </header>

  <div class="d-flex gap-2 px-3 py-2 border-bottom" role="group" aria-label="Chat-Modus">
    <button type="button" class="btn btn-sm btn-outline-roomies" aria-pressed={!creating}
      onclick={() => creating = false}>Fragen stellen</button>
    <button type="button" class="btn btn-sm btn-outline-roomies" aria-pressed={creating}
      onclick={() => creating = true}>Mit KI erstellen</button>
  </div>

  <div class="flex-grow-1 chat-mode" class:d-none={creating}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable transcript must be reachable by keyboard.) -->
  <div class="chat-transcript p-3" role="log" aria-label="Unterhaltung" tabindex="0" bind:this={transcript}>
    {#if messages.length === 0}
      <p class="mb-3">Hallo! Frag mich nach Aufgaben, Einkäufen oder Ausgaben in deiner WG.</p>
      <div class="d-flex flex-column align-items-start gap-2">
        {#each examples as question (question)}
          <button class="btn btn-sm btn-outline-roomies text-start" type="button" onclick={() => send(question)}>
            {question}
          </button>
        {/each}
      </div>
    {/if}
    {#each messages as message, index (index)}
      <div class="chat-bubble rounded-3 px-3 py-2 mb-2 {message.role === 'user' ? 'roomies-tint ms-auto' : 'border me-auto'}">
        <span class="d-block small fw-semibold mb-1">{message.role === "user" ? "Du" : "Roomies"}</span>
        <p class="mb-0">{message.content}</p>
      </div>
    {/each}
    {#if pending}
      <p class="small text-body-secondary d-flex align-items-center gap-2 mb-0" role="status">
        <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
        Roomies antwortet …
      </p>
    {/if}
    {#if failure}
      <div class="alert alert-warning mb-0">
        <p class="mb-2" role="alert">{failure}</p>
        <button type="button" class="btn btn-sm btn-outline-roomies" onclick={() => send(failedMessage, true)}>
          Erneut versuchen
        </button>
      </div>
    {/if}
  </div>

  <form class="d-flex gap-2 border-top p-3" method="post"
    onsubmit={(event) => { event.preventDefault(); void send(draft); }}>
    <label class="visually-hidden" for={`${id}-message`}>Nachricht</label>
    <input id={`${id}-message`} class="form-control" type="text" placeholder="Nachricht schreiben …"
      maxlength="2000" enterkeyhint="send" required bind:this={composer} bind:value={draft} />
    <button class="btn btn-roomies" type="submit" disabled={pending || !draft.trim()}>Senden</button>
  </form>
  </div>
  <div class="flex-grow-1 chat-mode" class:d-none={!creating}>
    <AiCreationDraft {householdId} {adminContext} />
  </div>
</dialog>

<style>
  .chat-launcher {
    position: fixed;
    right: 1rem;
    bottom: max(1rem, env(safe-area-inset-bottom));
    z-index: 1030;
  }

  .chat-panel {
    position: fixed;
    inset: auto 1rem max(1rem, env(safe-area-inset-bottom)) auto;
    width: min(27rem, calc(100% - 2rem));
    height: min(36rem, calc(100dvh - 2rem));
    max-height: none;
    margin: 0;
    padding: 0;
    color: var(--bs-body-color);
    background-color: var(--roomies-surface);
    border: 1px solid var(--roomies-action);
  }

  .chat-panel[open] {
    display: flex;
    flex-direction: column;
  }

  .chat-mode {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .chat-panel::backdrop {
    background-color: rgba(var(--bs-black-rgb), 0.35);
  }

  .chat-transcript {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .chat-bubble {
    width: fit-content;
    max-width: 90%;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
</style>
