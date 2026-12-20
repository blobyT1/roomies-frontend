<script>
  import PageInfo from "#lib/PageInfo.svelte";

  let { data, form } = $props();
  const startAction = $derived(`?${new URLSearchParams({ householdId: data.household?.id ?? "" })}&/start`);
</script>

<svelte:head><title>Super-Admin | Roomies</title></svelte:head>

<header class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Super-Admin</h1>
  <PageInfo title="Super-Admin" description="Wähle eine WG und öffne Roomies im Namen eines aktiven Mitglieds. Aktionen werden deinem Auth0-Konto und dem ausgewählten Mitglied zugeordnet." />
</header>
<p class="lead mb-4">Haushalte ansehen und im Namen eines Mitglieds handeln.</p>

{#if data.acting}
  <form method="post" action="?/stop" class="mb-4">
    <button type="submit" class="btn btn-outline-roomies">Super-Admin-Modus beenden</button>
  </form>
{/if}

{#if form?.error}<p class="alert alert-warning" role="alert">{form.error}</p>{/if}

<section class="card card-body mb-4">
  <form method="get" action="/super-admin" class="mb-3">
    <label for="super-admin-household" class="form-label fw-semibold">Haushalt</label>
    <div class="d-flex flex-wrap gap-2">
      <select id="super-admin-household" name="householdId" class="form-select w-auto mw-100"
        value={data.household?.id ?? ""} onchange={(event) => event.currentTarget.form.requestSubmit()}>
        <option value="">Haushalt auswählen</option>
        {#each data.households as household (household.id)}
          <option value={household.id}>{household.name}{household.place ? ` · ${household.place}` : ""}</option>
        {/each}
      </select>
      <noscript><button type="submit" class="btn btn-outline-roomies">Anzeigen</button></noscript>
    </div>
  </form>

  {#if data.household && data.members.length}
    <form method="post" action={startAction}>
      <input type="hidden" name="householdId" value={data.household.id} />
      <ul class="list-group list-group-flush">
        {#each data.members as member (member.id)}
          <li class="list-group-item px-0 d-flex flex-wrap align-items-center justify-content-between gap-2">
            <div class="text-break">
              <strong>{member.name}</strong>
              <div class="small text-body-secondary">
                {member.role === "ADMIN" ? "WG-Admin" : "Mitglied"}
                {#if member.status !== "ACTIVE"} · Inaktiv{/if}
                {#if data.actingMemberId === member.id} · Ausgewählt{/if}
              </div>
            </div>
            {#if member.status === "ACTIVE"}
              <button type="submit" class="btn btn-sm btn-outline-roomies" name="memberId" value={member.id}>
                Als {member.name} öffnen
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    </form>
  {:else if data.household}
    <p class="text-body-secondary mb-0">Diese WG hat keine Mitglieder.</p>
  {:else if !data.households.length}
    <p class="text-body-secondary mb-0">Es gibt noch keine Haushalte.</p>
  {/if}
</section>
