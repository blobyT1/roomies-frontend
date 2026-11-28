<script>
  let { form } = $props();
</script>

<div class="row justify-content-center">
  <section class="col-sm-10 col-md-7 col-lg-6 col-xl-5" aria-labelledby="demo-heading">
    <div class="card shadow-sm">
      <div class="card-body p-4 p-md-5">
        <h1 class="h3 mb-2" id="demo-heading">Roomies Demo</h1>
        <p class="text-body-secondary">Enter the Demo access password. Then sign in with Auth0.</p>

        {#if form?.error}
          <p class="alert alert-danger" role="alert" id="demo-password-error">{form.error}</p>
        {/if}

        <form method="post">
          <label for="demo-password" class="form-label">Demo access password</label>
          <input id="demo-password" name="password" class="form-control mb-3" type="password"
            autocomplete="current-password" maxlength="256" required
            aria-describedby={form?.error ? "demo-password-error" : undefined} />
          <div class="d-flex align-items-center flex-wrap gap-3">
            <button class="btn btn-roomies" type="submit">Continue to login</button>
            <a class="roomies-link" href="/">Back to selection</a>
          </div>
        </form>
      </div>
    </div>
  </section>
</div>
