<script>
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import RoomiesChat from "#lib/RoomiesChat.svelte";
  import favicon from "#lib/assets/favicon.svg";
  import "./styles.css";

  let { data, children } = $props();
  let mode = $state("light");
  let palette = $state("green");
  const chatHouseholdId = $derived.by(() => {
    if (data.environment === "REAL") return data.membership?.householdId;
    const { householdId, households } = page.data;
    if (data.environment === "DEMO" && households?.some(({ id }) => id === householdId)) return householdId;
  });

  const palettes = ["Green", "Blue", "Yellow", "Red", "Orange", "Violet"];

  onMount(() => {
    const { bsTheme, roomiesPalette } = document.documentElement.dataset;
    mode = bsTheme;
    palette = roomiesPalette;
  });

  function applyTheme() {
    const { dataset } = document.documentElement;
    dataset.bsTheme = mode;
    dataset.roomiesPalette = palette;

    try {
      localStorage.setItem("roomies-theme", JSON.stringify({ mode, palette }));
    } catch {
      // The selected theme still works for this visit when storage is blocked.
    }
  }

  const navigation = [
    { label: "Dashboard", href: "/" },
    { label: "Roomie Score", href: "/roomie-score" },
    { label: "Weather", href: "/weather" },
    { label: "Chores", href: "/chores" },
    { label: "Shopping List", href: "/shopping" },
    { label: "Finances", href: "/finances" },
    { label: "Members", href: "/members" },
    { label: "Household", href: "/household" },
  ];

  function householdHref(href, id = data.membership?.householdId) {
    if (data.environment === "DEMO" && chatHouseholdId
      && (href === "/weather" || (href === "/" && page.route.id === "/weather"))) {
      const params = new URLSearchParams({ householdId: chatHouseholdId });
      if (page.data.memberId) params.set("memberId", page.data.memberId);
      return `${href}?${params}`;
    }
    return id ? `${href}?${new URLSearchParams({ householdId: id })}` : href;
  }
</script>

<svelte:head>
  <title>Roomies</title>
  <link rel="icon" href={favicon} />
</svelte:head>

<nav class="navbar navbar-expand-xl border-bottom roomies-navbar" aria-label="Main navigation">
  <div class="container">
    <a class="navbar-brand fw-bold me-lg-4" href={householdHref("/")}>roomies.</a>
    <button
      class="navbar-toggler"
      type="button"
      data-bs-toggle="collapse"
      data-bs-target="#navbarNav"
      aria-controls="navbarNav"
      aria-expanded="false"
      aria-label="Toggle navigation"
    >
      <span class="navbar-toggler-icon"></span>
    </button>
    <div class="collapse navbar-collapse flex-xl-wrap gap-xl-2" id="navbarNav">
      {#if data.user && (data.environment === "DEMO" || data.membership)}
        <ul class="navbar-nav gap-xl-1 pt-2 pt-xl-0">
          {#each navigation as { label, href } (href)}
            {@const active = page.route.id === href}
            <li class="nav-item">
              <a
                class="nav-link rounded-2 px-3"
                class:active
                aria-current={active ? "page" : undefined}
                href={householdHref(href)}
              >{label}</a>
            </li>
          {/each}
        </ul>
      {/if}
      {#if data.superAdmin}
        <a class="nav-link rounded-2 px-3" href="/super-admin">Super-Admin</a>
      {/if}
      {#if data.membership}
        {#if data.memberships.length > 1}
          <form method="get" action={page.url.pathname} class="d-flex flex-wrap align-items-center gap-2 py-2 py-xl-0">
            {#if page.route.id === "/roomie-score" && page.url.searchParams.has("month")}
              <input type="hidden" name="month" value={page.url.searchParams.get("month")} />
            {/if}
            {#if page.route.id === "/chores" && page.url.searchParams.has("status")}
              <input type="hidden" name="status" value={page.url.searchParams.get("status")} />
            {/if}
            <label class="visually-hidden" for="active-household">Active household</label>
            <select class="form-select form-select-sm w-auto" id="active-household" name="householdId"
              value={data.membership.householdId} onchange={(event) => event.currentTarget.form.requestSubmit()}>
              {#each data.memberships as { householdId, householdName } (householdId)}
                <option value={householdId}>{householdName}</option>
              {/each}
            </select>
            <noscript><button class="btn btn-sm btn-outline-roomies" type="submit">Switch household</button></noscript>
          </form>
        {:else}
          <span class="small fw-semibold text-break">{data.membership.householdName}</span>
        {/if}
      {/if}
      <div class="d-flex flex-wrap gap-2 ms-xl-auto flex-shrink-0 pt-2 pb-2 py-xl-0" role="group" aria-label="Theme settings">
        <label class="visually-hidden" for="roomies-theme-mode">Appearance</label>
        <select id="roomies-theme-mode" class="form-select form-select-sm w-auto" value={mode}
          onchange={(event) => { mode = event.currentTarget.value; applyTheme(); }}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>

        <label class="visually-hidden" for="roomies-theme-palette">Color palette</label>
        <select id="roomies-theme-palette" class="form-select form-select-sm w-auto" value={palette}
          onchange={(event) => { palette = event.currentTarget.value; applyTheme(); }}>
          {#each palettes as label (label)}
            <option value={label.toLowerCase()}>{label}</option>
          {/each}
        </select>
      </div>
      {#if data.user}
        <div class="d-flex align-items-center flex-wrap gap-2 pb-2 pb-xl-0">
          <span class="badge roomies-tint roomies-accent-text">
            <span class="visually-hidden">Active environment: </span>
            {data.environment === "DEMO" ? "Roomies Demo" : "Roomies"}
          </span>
          <span class="small text-break" style="max-width: 12rem">{data.user.name}</span>
          <form method="post" action="/logout">
            <button type="submit" class="btn btn-sm btn-outline-roomies">Logout</button>
          </form>
        </div>
      {/if}
    </div>
  </div>
</nav>

<main class="container py-4 py-lg-5">
  {#if data.adminContext && data.membership}
    <aside class="alert alert-warning d-flex flex-wrap align-items-center justify-content-between gap-2" aria-label="Super-Admin-Modus">
      <span><strong>Super-Admin</strong> · Du handelst als {data.membership.memberName} in {data.membership.householdName}.</span>
      <form method="post" action="/super-admin?/stop">
        <button class="btn btn-sm btn-outline-roomies" type="submit">Modus beenden</button>
      </form>
    </aside>
  {/if}
  {@render children()}
  {#if data.chatUserKey && data.environment === "DEMO" && !chatHouseholdId}
    <p class="small text-body-secondary mt-4 mb-0">Wähle zuerst eine WG aus, um den Roomies Chat zu nutzen.</p>
  {/if}
</main>

{#if data.chatUserKey && chatHouseholdId && page.route.id !== "/onboarding"}
  {#key JSON.stringify([data.chatUserKey, data.environment, chatHouseholdId, data.adminContext])}
    <RoomiesChat householdId={chatHouseholdId} adminContext={data.adminContext} />
  {/key}
{/if}
