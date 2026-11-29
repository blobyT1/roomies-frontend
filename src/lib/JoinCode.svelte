<script>
  let { joinCode } = $props();
  let feedback = $state("");
  const expiry = new Intl.DateTimeFormat("en-CH", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Zurich" });

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(joinCode.code);
      feedback = "Code copied.";
    } catch {
      feedback = "Select the code above and copy it manually.";
    }
  }
</script>

<div class="roomies-tint rounded-3 p-3 my-3">
  <h2 class="h6">Join Code</h2>
  <p class="mb-2">Share this code with the people you want to invite. Copy it before leaving this page.</p>
  <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
    <code class="text-body user-select-all text-break">{joinCode.code}</code>
    <button class="btn btn-sm btn-outline-roomies" type="button" onclick={copyCode}>Copy Code</button>
  </div>
  <p class="small mb-0">Expires <time datetime={joinCode.expiresAt}>{expiry.format(new Date(joinCode.expiresAt))}</time> (Zurich time)</p>
  <span class="small" role="status">{feedback}</span>
</div>
