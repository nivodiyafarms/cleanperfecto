export const PRIMARY_NAV_LINKS = [
  { href: "/#services", label: "Services" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#specializations", label: "Specializations" },
  { href: "/#service-area", label: "Service area" },
  { href: "/add-ons", label: "Add-ons" },
  { href: "/rewards", label: "Offers & Rewards" },
] as const;

/** Logo home-anchor — root-relative so it works from /add-ons and /rewards. */
export const SITE_LOGO_HREF = "/#hero" as const;
