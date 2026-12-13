<script>
  import { navigating } from "$app/state";
  import PageInfo from "#lib/PageInfo.svelte";
  import WeatherCard from "#lib/WeatherCard.svelte";

  let { data } = $props();
  let changingHousehold = $derived(navigating.to?.route.id === "/weather"
    && navigating.to.url.searchParams.get("householdId") !== data.householdId);
</script>

<svelte:head><title>Weather | Roomies</title></svelte:head>

<header class="d-flex align-items-center gap-2 mb-2">
  <h1 class="mb-0">Weather</h1>
  <PageInfo title="Weather" description="Sieh das aktuelle Wetter und die Fünf-Tage-Prognose für deine WG. Die Haushaltstipps helfen dir, Aufgaben wie Lüften oder Wäschetrocknen passend zum Wetter zu planen." />
</header>
<p class="lead mb-4">Check the forecast for your household.</p>

{#if data.environment === "DEMO" && data.households.length}
  <form class="mb-4 col-sm-6 col-lg-4" method="get">
    <label class="form-label fw-semibold" for="weather-household">Haushalt</label>
    <select class="form-select" id="weather-household" name="householdId" value={data.householdId}
      onchange={(event) => event.currentTarget.form.requestSubmit()}>
      <option value="">Haushalt auswählen</option>
      {#each data.households as { id, name } (id)}
        <option value={id}>{name}</option>
      {/each}
    </select>
    <noscript><button class="btn btn-secondary mt-2" type="submit">Haushalt anzeigen</button></noscript>
  </form>
{/if}

{#if changingHousehold}
  <p class="text-body-secondary" role="status">Wetter wird geladen…</p>
{:else if data.householdError}
  <p class="alert alert-warning" role="alert">{data.householdError}</p>
{:else if data.householdId}
  {#key data.householdId}
    <WeatherCard householdId={data.householdId} detailed />
  {/key}
{:else}
  <p class="text-body-secondary">Wähle einen Haushalt aus, um die Wettervorhersage zu sehen.</p>
{/if}
