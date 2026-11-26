<script>
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import favicon from "#lib/assets/favicon.svg";
  import "./styles.css";

  let { children } = $props();
  let mode = $state("light");
  let palette = $state("green");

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
    { label: "Chores", href: "/chores" },
    { label: "Shopping List", href: "/shopping" },
    { label: "Finances", href: "/finances" },
    { label: "Members", href: "/members" },
    { label: "Household", href: "/household" },
  ];
</script>

<svelte:head>
  <title>Roomies</title>
  <link rel="icon" href={favicon} />
</svelte:head>

<nav class="navbar navbar-expand-lg border-bottom roomies-navbar" aria-label="Main navigation">
  <div class="container">
    <a class="navbar-brand fw-bold me-lg-4" href="/">roomies.</a>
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
    <div class="collapse navbar-collapse" id="navbarNav">
      <ul class="navbar-nav gap-lg-1 pt-2 pt-lg-0">
        {#each navigation as { label, href } (href)}
          {@const active = page.route.id === href}
          <li class="nav-item">
            <a
              class="nav-link rounded-2 px-3"
              class:active
              aria-current={active ? "page" : undefined}
              {href}
            >{label}</a>
          </li>
        {/each}
      </ul>
      <div class="d-flex flex-wrap gap-2 ms-lg-auto flex-shrink-0 pt-2 pb-2 py-lg-0" role="group" aria-label="Theme settings">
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
    </div>
  </div>
</nav>

<main class="container py-4 py-lg-5">
  {@render children()}
</main>
