<script>
  import { page } from "$app/state";
  import favicon from "#lib/assets/favicon.svg";
  import "./styles.css";

  let { children } = $props();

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

<nav class="navbar navbar-expand-lg bg-white border-bottom roomies-navbar" aria-label="Main navigation">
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
    </div>
  </div>
</nav>

<main class="container py-4 py-lg-5">
  {@render children()}
</main>
