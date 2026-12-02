<script>
  let { pagination, hrefFor, label, showSinglePage = false } = $props();
  let current = $derived((pagination?.number ?? 0) + 1);
</script>

{#if pagination?.totalPages > 1}
  <nav class="d-flex flex-wrap align-items-center gap-2 mt-3" aria-label={label} data-sveltekit-reset="false">
    {#if current > 1}
      <a class="btn btn-sm btn-outline-secondary" href={hrefFor(current - 1)} rel="prev">Previous</a>
    {/if}
    <span class="small text-body-secondary">Page {current} of {pagination.totalPages}</span>
    {#if current < pagination.totalPages}
      <a class="btn btn-sm btn-outline-secondary" href={hrefFor(current + 1)} rel="next">Next</a>
    {/if}
  </nav>
{:else if showSinglePage && pagination?.totalPages === 1}
  <p class="small text-body-secondary mt-3 mb-0">Page 1 of 1</p>
{/if}
