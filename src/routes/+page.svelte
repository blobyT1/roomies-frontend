<script>
  const sections = [
    { title: "Chores", description: "Manage household tasks.", href: "/chores" },
    { title: "Shopping List", description: "Keep track of shared groceries.", href: "/shopping" },
    { title: "Finances", description: "Manage shared expenses.", href: "/finances" },
    { title: "Members", description: "View your shared flat members.", href: "/members" },
  ];
</script>

<header class="roomies-intro rounded-3 p-4 p-md-5 mb-4">
  <h1 class="display-5 fw-semibold mb-2">Welcome to Roomies!</h1>
  <p class="lead mb-0">Your shared flat, organized in one place.</p>
</header>

<div class="row row-cols-1 row-cols-sm-2 row-cols-xl-4 g-3">
  {#each sections as { title, description, href } (href)}
    <div class="col">
      <div class="card h-100">
        <div class="card-body d-flex flex-column p-4">
          <h2 class="card-title fs-5 mb-2">{title}</h2>
          <p class="card-text text-body-secondary mb-3">{description}</p>
          <p class="small text-body-secondary mt-auto mb-2">Coming soon</p>
          <a class="roomies-link align-self-start fw-semibold" {href}>Open {title}</a>
        </div>
      </div>
    </div>
  {/each}
</div>
