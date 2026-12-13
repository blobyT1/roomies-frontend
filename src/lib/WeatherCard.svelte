<script>
  import WeatherIcon from "#lib/WeatherIcon.svelte";

  let { householdId, href, detailed = false } = $props();
  let weather = $state(null);
  let error = $state("");
  let refreshCount = $state(0);
  let today = $derived(weather?.forecast[0]);

  const messages = {
    LOCATION_UNAVAILABLE: "Für diesen Haushaltsort gibt es keine Wetterdaten. Prüfe den Ort in den Haushaltseinstellungen.",
    LOCATION_AMBIGUOUS: "Der Haushaltsort ist mehrdeutig. Gib in den Haushaltseinstellungen Postleitzahl und Ort an.",
    UNAUTHENTICATED: "Deine Sitzung ist abgelaufen. Melde dich erneut an.",
    HOUSEHOLD_FORBIDDEN: "Du hast keinen Zugriff auf das Wetter für diesen Haushalt.",
    HOUSEHOLD_NOT_FOUND: "Der ausgewählte Haushalt wurde nicht gefunden.",
    INVALID_HOUSEHOLD_ID: "Wähle einen gültigen Haushalt aus.",
    WEATHER_UNAVAILABLE: "Wetterdaten sind vorübergehend nicht verfügbar. Bitte versuche es später erneut.",
  };
  const numbers = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });
  const dates = new Intl.DateTimeFormat("de-CH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  $effect(() => {
    const id = householdId;
    void refreshCount;
    const controller = new AbortController();
    weather = null;
    error = "";

    async function load() {
      try {
        const response = await fetch(`/api/weather?${new URLSearchParams({ householdId: id })}`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) weather = data;
        else error = messages[data.code] ?? messages.WEATHER_UNAVAILABLE;
      } catch {
        if (!controller.signal.aborted) error = messages.WEATHER_UNAVAILABLE;
      }
    }

    void load();
    return () => controller.abort();
  });

  function value(number, unit) {
    return Number.isFinite(number) ? `${numbers.format(number)} ${unit}` : "–";
  }

  function timestamp(date, zone) {
    return new Intl.DateTimeFormat("de-CH", {
      dateStyle: "short", timeStyle: "short", timeZone: zone,
    }).format(new Date(date));
  }
</script>

{#snippet metric(label, number, unit)}
  <div>
    <dt class="small text-body-secondary fw-normal">{label}</dt>
    <dd class="mb-0">{value(number, unit)}</dd>
  </div>
{/snippet}

<section class="card mb-4" aria-label={detailed ? "Wettervorhersage" : "Wetter im Haushalt"}>
  <div class="card-body p-3 p-md-4">
    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
      <div>
        <h2 class="h4 mb-0">{weather ? weather.location.name : "Wetter"}</h2>
        {#if !detailed && today}
          <time class="small text-body-secondary" datetime={today.date}>{dates.format(new Date(today.date))}</time>
        {/if}
      </div>
      {#if href}<a class="btn btn-sm btn-outline-roomies" href={href}>Zur Wettervorhersage</a>{/if}
      {#if detailed && weather}
        <button class="btn btn-sm btn-outline-primary" type="button" onclick={() => refreshCount++}>Aktualisieren</button>
      {/if}
    </div>

    {#if error}
      <p class="alert alert-warning" role="alert">{error}</p>
      <button class="btn btn-sm btn-outline-primary mb-3" type="button" onclick={() => refreshCount++}>Erneut versuchen</button>
    {:else if !weather}
      <p class="text-body-secondary" role="status">Wetter wird geladen…</p>
    {:else if detailed}
      {@const { location, current, forecast } = weather}
      <p class="text-body-secondary">{[location.region, location.country].filter(Boolean).join(", ")}</p>
      <div class="d-flex align-items-center gap-3 mb-3 roomies-accent-text">
        <WeatherIcon category={current.conditionCategory} isDay={current.isDay} />
        <p class="h3 mb-0">{value(current.temperature, "°C")}</p>
        <p class="mb-0">{current.condition}</p>
      </div>

      <dl class="d-flex flex-wrap gap-3 mb-2">
        {@render metric("Gefühlt", current.apparentTemperature, "°C")}
        {@render metric("Luftfeuchtigkeit", current.humidity, "%")}
        {@render metric("Wind", current.windSpeed, "km/h")}
        {@render metric("Aktueller Niederschlag", current.precipitation, "mm")}
      </dl>
      <p class="small text-body-secondary">Beobachtet am
        <time datetime={current.observedAt}>{timestamp(current.observedAt, location.timezone)}</time>
        ({location.timezone})
      </p>

      <ul class="list-group mb-3" aria-label="Tagesprognosen">
        {#each forecast as day (day.date)}
          <li class="list-group-item py-3">
            <div class="d-flex align-items-center gap-2">
              <WeatherIcon category={day.conditionCategory} />
              <div>
                <strong><time datetime={day.date}>{dates.format(new Date(day.date))}</time></strong>
                <p class="small mb-0">{day.condition}</p>
              </div>
            </div>
            <dl class="d-flex flex-wrap gap-3 mt-2 mb-2">
              {@render metric("Minimum", day.minTemperature, "°C")}
              {@render metric("Maximum", day.maxTemperature, "°C")}
              {@render metric("Max. Niederschlagswahrscheinlichkeit", day.precipitationProbability, "%")}
              {@render metric("Erwarteter Niederschlag", day.precipitationSum, "mm")}
              {#if day.snowfallSum > 0 || ["SNOW", "SNOW_SHOWERS"].includes(day.conditionCategory)}
                {@render metric("Neuschnee", day.snowfallSum, "cm")}
              {/if}
              {@render metric("Max. Wind", day.maxWindSpeed, "km/h")}
              {@render metric("Max. Böen", day.maxWindGusts, "km/h")}
            </dl>
            <p class="mb-0"><strong>Haushaltstipp</strong> · {day.householdTip}</p>
          </li>
        {/each}
      </ul>

    {:else}
      {@const { current } = weather}
      <div class="d-flex flex-wrap align-items-center gap-3 gap-md-4">
        <div class="d-flex align-items-center gap-3">
          <div class="today-icon roomies-tint roomies-accent-text rounded-3 p-2">
            <WeatherIcon category={current.conditionCategory} isDay={current.isDay} />
          </div>
          <div>
            <p class="today-temperature roomies-accent-text fw-semibold mb-0">{value(current.temperature, "°C")}</p>
            <p class="text-body-secondary mb-0">{current.condition}</p>
          </div>
        </div>
        {#if today?.householdTip}
          <div class="today-tip roomies-tint rounded-3 px-3 py-2">
            <strong class="small roomies-accent-text">Haushaltstipp</strong>
            <p class="mb-0">{today.householdTip}</p>
          </div>
        {/if}
      </div>
    {/if}

    {#if weather}
      <p class="small text-body-secondary mb-1" class:mt-3={!detailed}>Abgerufen am
        <time datetime={weather.updatedAt}>{timestamp(weather.updatedAt, weather.location.timezone)}</time>
        ({weather.location.timezone})
      </p>
    {/if}
    <p class="small text-body-secondary mb-0">
      <a href="https://open-meteo.com/">Weather data by Open-Meteo</a>
      · Ortsdaten von <a href="https://www.geonames.org/">GeoNames</a>
      · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
    </p>
  </div>
</section>

<style>
  .today-icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 3.25rem;
    height: 3.25rem;
  }

  .today-temperature {
    font-size: clamp(1.75rem, 4vw, 2.5rem);
    line-height: 1.1;
  }

  .today-tip {
    flex: 1 1 15rem;
    max-width: 42rem;
    border-inline-start: 0.2rem solid var(--roomies-action);
  }
</style>
