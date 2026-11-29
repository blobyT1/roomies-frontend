<script>
  let { title, description } = $props();
  const id = $props.id();
  let trigger;
  let dialog;
</script>

<button
  bind:this={trigger}
  class="btn btn-sm btn-outline-roomies rounded-circle flex-shrink-0 info-trigger"
  type="button"
  aria-label={`About ${title}`}
  aria-haspopup="dialog"
  aria-controls={id}
  onclick={() => dialog.showModal()}
>i</button>

<dialog bind:this={dialog} {id} class="info-dialog rounded-3 p-4 shadow"
  aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
  onclose={() => trigger?.focus()}>
  <h2 class="h5 roomies-accent-text" id={`${id}-title`}>{title}</h2>
  <p class="mb-3" id={`${id}-description`}>{description}</p>
  <form method="dialog" class="d-flex justify-content-end">
    <button class="btn btn-sm btn-outline-roomies" type="submit">Close</button>
  </form>
</dialog>

<style>
  .info-trigger {
    display: inline-grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
    font-weight: 700;
  }

  .info-dialog {
    width: min(25rem, calc(100% - 2rem));
    color: var(--bs-body-color);
    background-color: var(--roomies-surface);
    border: 1px solid var(--roomies-action);
  }

  .info-dialog::backdrop {
    background-color: rgba(var(--bs-black-rgb), 0.55);
  }
</style>
