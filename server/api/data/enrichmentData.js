/**
 * Static enrichment home CMS + section overlays that stay in JS
 * (FAQs, related links, CTAs). Program/calendar/school/camp/club data
 * is loaded from SQLite via services/enrichmentStore.js.
 */
const ENRICHMENT_BASE = "https://enrichment.bayareachess.com";
const POLICIES_PDF = `${ENRICHMENT_BASE}/sites/default/files/2026-05/Policies.-2026.pdf`;
const TEAM_APPLY =
  "https://docs.google.com/forms/d/e/1FAIpQLSf_CJ5BJ1CaeBkzAjBbzsGgB_hdWhuqEQBhf5J_vQ8V62xL_g/viewform";

module.exports = {
  hero: {
    badge: "Camps · Clubs · Classes · Teams",
    title: "Welcome to Bay Area Chess",
    titleEm: "Enrichment",
    description:
      "Chess for every age and level — online classes, school programs, drop-in clubs, seasonal camps, tournament teams, and first-time practice events across the Bay Area.",
  },
  stats: [
    { value: "100+", label: "School & online programs" },
    { value: "7", label: "Weekly club locations" },
    { value: "1:10", label: "Online coach ratio target" },
  ],
  pillars: [
    { title: "Classes", description: "Live Zoom + ChessKid lessons, beginner through advanced.", section: "classes", linkLabel: "See classes" },
    { title: "Camps", description: "Chess, Master, and Strategy-Games camps on school breaks.", section: "camps", linkLabel: "Find a camp" },
    { title: "Afterschool", description: "On-campus and lunchtime chess at Bay Area schools.", section: "afterschool", linkLabel: "Find a school" },
    { title: "Clubs", description: "Drop-in weekly clubs — register online or pay at the door.", section: "clubs", linkLabel: "Club schedule" },
    { title: "Teams", description: "Tournament-focused training for rated scholastic players.", section: "teams", linkLabel: "Team info" },
    { title: "Rising Star", description: "Practice tournament for unrated first-timers + parent seminar.", section: "rising-star", linkLabel: "Next event" },
  ],
  // Home "Featured activities" is built from offerings with promote_on_home = 1 (see enrichmentStore.loadPromotedFeatured).
  featured: [],

  // Section overlays: FAQs + related links remain in JS (not DB-driven).
  classes: {
    faqs: [
      {
        q: "What is the difference between Track A and Track S?",
        a: "Track A regular terms are 7 weeks with a championship on the final class. Track S summer sessions are 6 weeks and may offer multi-class bundles. Curriculum and format are otherwise the same.",
      },
      {
        q: "When do I get Zoom / ChessKid info?",
        a: "ChessKid memberships are emailed a few days before the course starts. Orientations with schedule and Zoom links go out ~24 hours before the first session. Late registrants receive info as soon as we process the order. Check spam (especially Hotmail) before emailing enrich@bayareachess.com.",
      },
      {
        q: "Can I take more than one class per week?",
        a: "Yes — courses are à la carte. Multiple purchases in one transaction trigger a 10% discount on the extra items. Summer Track S also offers multi-class passes.",
      },
      {
        q: "Are there trial classes?",
        a: "We do not offer term trials. Occasional single-session online options may be posted separately.",
      },
      {
        q: "Do I have to pay with PayPal?",
        a: "Most registrants use PayPal’s Guest Payment option for debit/credit without a PayPal login. Look for the guest link under the PayPal button.",
      },
      {
        q: "Can I choose my coach in advance?",
        a: "Staffing can change through the course start date as some courses do not run and others need multiple coaches. Mentorship preferences are noted when possible but are not guaranteed.",
      },
    ],
    links: [
      { label: "Online FAQ", href: "/enrichment/faq-online" },
      { label: "Skill levels", href: "/enrichment/skill-levels" },
      { label: "New players guide", href: "/enrichment/new-players" },
      { label: "Policies (PDF)", href: POLICIES_PDF },
    ],
  },

  camps: {
    links: [
      { label: "Camp menu (All)", href: "/enrichment/camps-all" },
      { label: "Strategy-Games camps", href: "/enrichment/strategy-games" },
      { label: "Policies (PDF)", href: POLICIES_PDF },
    ],
  },

  afterschool: {
    faqs: [
      {
        q: "What will my child learn?",
        a: "Chess as a healthy academic game — patience, planning, and decision-making — plus sportsmanship and learning from losses.",
      },
      {
        q: "How do rewards work?",
        a: "Students earn enrichment points for learning and behavior, then collect rewards, trophies, and medals. Points are cumulative year after year.",
      },
      {
        q: "Late pick-up fees?",
        a: "0–10 min free. 10–20 min $20. 20–30 min $40. 30–60 min $80. Fees go to the coach, not BAC.",
      },
      {
        q: "Cancellation / refund?",
        a: "Before first class: refund minus $25. After first but before second: prorated minus one class and $25. No refunds after the second class.",
      },
    ],
    links: [
      { label: "Afterschool FAQ & info", href: "/enrichment/afterschool-info" },
      { label: "Lunchtime chess", href: "/enrichment/lunchtime" },
      { label: "Skill levels", href: "/enrichment/skill-levels" },
      { label: "Coaches", href: "/enrichment/coaches" },
      { label: "FSA receipts", href: "/enrichment/fsa-receipts" },
      { label: "Policies (PDF)", href: POLICIES_PDF },
      { label: "Testimonials", href: "/enrichment/testimonials" },
    ],
  },

  clubs: {
    links: [
      { label: "Clubs overview", href: "/enrichment/clubs" },
      { label: "Policies (PDF)", href: POLICIES_PDF },
    ],
  },

  teams: {
    links: [
      { label: "Team details", href: "/enrichment/tournament-team" },
      { label: "Tournament site (rated events)", href: "https://www.bayareachess.com" },
    ],
  },

  risingStar: {
    links: [
      { label: "Register on enrichment site", href: `${ENRICHMENT_BASE}/RisingStars` },
    ],
  },

  resources: {
    id: "resources",
    kicker: "",
    title: "Guides & community",
    intro: "",
    cards: [
      {
        title: "Skill levels",
        body: "Levels 1–5 from absolute beginner through Advanced II, with ChessKid benchmarks.",
        href: "/enrichment/skill-levels",
      },
      {
        title: "New players",
        body: "Where absolute beginners should start — online Level 1, clubs, camps, and after-school.",
        href: "/enrichment/new-players",
      },
      {
        title: "Coaches",
        body: "Meet the enrichment coaching roster and leadership team.",
        href: "/enrichment/coaches",
      },
      {
        title: "Volunteers",
        body: "Ages 13–17: help at clubs, camps, and major tournament events.",
        href: "/enrichment/volunteers",
      },
      {
        title: "Testimonials",
        body: "Unsolicited feedback from parents and students about classes, camps, and clubs.",
        href: "/enrichment/testimonials",
      },
      {
        title: "FSA receipts",
        body: "Dependent-care FSA guidance for weekday camps and after-school (weekend clubs/teams usually not eligible). Tax ID 26-2776273. Custom receipt $9.",
        href: "/enrichment/fsa-receipts",
      },
      {
        title: "Policies",
        body: "Current enrichment policies PDF (registration, refunds, conduct).",
        href: POLICIES_PDF,
      },
      {
        title: "Login",
        body: "Use this site login for tournaments. Enrichment registration on the live enrichment site may still need a separate account.",
        href: "/login",
      },
    ],
  },

  faq: {
    kicker: "Ask BAC",
    title: "Enrichment FAQ",
    intro: "Deduped answers from online and after-school FAQs. Rated tournament questions belong on the Tournaments site.",
    items: [
      {
        q: "Which site — Enrichment or Tournaments?",
        a: "Camps, classes, clubs, ChessKid, practice events, and teams → enrichment.bayareachess.com (enrich@bayareachess.com). USCF-rated events → bayareachess.com (events@bayareachess.com). Different logins on each site.",
      },
      {
        q: "What will my child learn?",
        a: "Chess as a healthy academic game — patience, planning, decision-making, sportsmanship, and learning from mistakes.",
      },
      {
        q: "How do rewards / points work?",
        a: "Students earn enrichment points for learning and behavior, then redeem rewards, trophies, and medals. Points accumulate year to year.",
      },
      {
        q: "Do weekend clubs require registration?",
        a: "No. Pay at the door (many pages also allow online registration). Bundles (8+2 free) are purchased on-site with the coach and last 12 months.",
      },
      {
        q: "What about FSA / tax ID?",
        a: "Weekday camps and before/after-school programs are typically Dependent Care FSA eligible for children under 13. Weekend clubs and teams usually are not — confirm with your provider. Tax ID: 26-2776273. Optional custom FSA receipt: $9 via the payments page.",
      },
      {
        q: "Late pick-up / refunds?",
        a: "Late pick-up: 0–10 free, then $20 / $40 / $80 tiers (paid to coach). Refunds: before class 1 minus $25; after class 1 before class 2 prorated minus one class + $25; none after class 2. See Policies PDF.",
      },
    ],
    links: [
      { label: "Online FAQ", href: "/enrichment/faq-online" },
      { label: "Afterschool FAQ", href: "/enrichment/afterschool-info" },
      { label: "Policies (PDF)", href: POLICIES_PDF },
      { label: "FSA receipts", href: "/enrichment/fsa-receipts" },
      { label: "Testimonials", href: "/enrichment/testimonials" },
      { label: "Volunteers", href: "/enrichment/volunteers" },
      { label: "Coaches", href: "/enrichment/coaches" },
    ],
  },

  contact: {
    email: "enrich@bayareachess.com",
    notes: [
      "Enrichment: enrich@bayareachess.com",
      "Tournaments: events@bayareachess.com · bayareachess.com",
    ],
  },
  externalHome: ENRICHMENT_BASE,
};
