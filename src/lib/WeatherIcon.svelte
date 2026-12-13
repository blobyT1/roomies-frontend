<script>
  let { category, isDay = true } = $props();
  const rain = ["DRIZZLE", "FREEZING_DRIZZLE", "RAIN", "FREEZING_RAIN", "RAIN_SHOWERS"];
  const snow = ["SNOW", "SNOW_SHOWERS"];
</script>

<svg class="weather-icon flex-shrink-0" aria-hidden="true" width="32" height="32" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  {#if category === "CLEAR" || category === "MAINLY_CLEAR"}
    {#if isDay === false}
      <path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z" />
    {:else}
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    {/if}
  {:else if category === "FOG"}
    <path d="M4 8h12M7 12h13M3 16h12M8 20h12" />
  {:else if category && category !== "UNKNOWN"}
    <path d="M6 16a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.4 1.2 3.5 3.5 0 1 1 .7 6.8H6Z" />
    {#if rain.includes(category)}
      <path d="m8 19-1 2m5-2-1 2m5-2-1 2" />
    {:else if snow.includes(category)}
      <path d="M7 20h.1m4 1h.1m4-1h.1" />
    {:else if category === "THUNDERSTORMS"}
      <path d="m12 15-2 4h4l-2 3" />
    {:else if category === "PARTLY_CLOUDY"}
      <path d="M15 3a4 4 0 0 1 6 4m-3-6v1m4 2 1-1" />
    {/if}
  {:else}
    <circle cx="12" cy="12" r="9" />
    <path d="M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2m0 3h.01" />
  {/if}
</svg>
