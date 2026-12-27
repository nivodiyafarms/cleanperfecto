export type LocationRegion =
  | "North DFW / 380 Corridor"
  | "Denton County & Lake Lewisville"
  | "Collin County"
  | "Dallas & Inner Suburbs"
  | "Mid-Cities & Tarrant County";

export const LOCATION_REGIONS: readonly LocationRegion[] = [
  "North DFW / 380 Corridor",
  "Denton County & Lake Lewisville",
  "Collin County",
  "Dallas & Inner Suburbs",
  "Mid-Cities & Tarrant County",
] as const;

export interface LocationServiceCard {
  id: "standard" | "deep" | "move" | "commercial";
  prompt: string;
  title: string;
  summary: string;
}

export interface LocationFaq {
  question: string;
  answer: string;
}

export interface BaseLocation {
  slug: string;
  name: string;
  state: "TX";
  county: string;
  region: LocationRegion;
  published: boolean;
  /** Verified ZIP codes from CleanPerfecto's DFW travel coverage table. */
  zipCodes: readonly string[];
  nearbySlugs: readonly string[];
}

export interface PublishedLocation extends BaseLocation {
  published: true;
  metaTitle: string;
  metaDescription: string;
  heroHeadline: string;
  heroSubheadline: string;
  localContextHeading: string;
  localContextBody: string;
  neighborhoods: readonly string[];
  servicesHeading: string;
  servicesIntro: string;
  serviceCards: readonly LocationServiceCard[];
  recurringHeading: string;
  recurringBody: string;
  faqs: readonly LocationFaq[];
}

export interface DirectoryOnlyLocation extends BaseLocation {
  published: false;
}

export type DfwLocation = PublishedLocation | DirectoryOnlyLocation;

export const DFW_LOCATIONS: readonly DfwLocation[] = [
  // =========================================================================
  // WAVE 1 PUBLISHED CITIES (12)
  // =========================================================================
  {
    slug: "frisco",
    name: "Frisco",
    state: "TX",
    county: "Collin & Denton Counties",
    region: "North DFW / 380 Corridor",
    published: true,
    zipCodes: ["75033", "75034", "75035", "75036"],
    nearbySlugs: ["prosper", "little-elm", "plano", "the-colony", "celina"],
    metaTitle: "House Cleaning in Frisco, TX | CleanPerfecto",
    metaDescription:
      "Professional house, deep, move-out, and recurring cleaning in Frisco, TX. Supplies included, upfront quote range, and our 24-Hour Make-It-Right Promise.",
    heroHeadline: "House Cleaning in Frisco, TX",
    heroSubheadline:
      "Reliable residential, deep, and move-out cleaning for busy Frisco homes—with supplies included and clear pricing confirmed before we arrive.",
    localContextHeading: "Built for Frisco's busy family homes and townhomes",
    localContextBody:
      "From two-story homes near Stonebriar and Phillips Creek Ranch to newer builds along the Dallas North Tollway and Eldorado Parkway, Frisco households juggle work commutes, youth sports, and packed weekends. CleanPerfecto handles the detailed kitchen, bathroom, and floor work so you can walk into a genuinely reset home.",
    neighborhoods: [
      "Stonebriar",
      "Phillips Creek Ranch",
      "Starwood",
      "Newman Village",
      "Frisco Lakes",
      "The Trails",
      "Panther Creek",
      "Grayhawk",
    ],
    servicesHeading: "Cleaning services tailored to Frisco properties",
    servicesIntro:
      "Whether your home needs a dependable weekly upkeep or a top-to-bottom reset before hosting, we match the service scope to your property's layout and condition.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Busy week with school and work?",
        title: "Standard Cleaning",
        summary:
          "Consistent kitchen, bath, dusting, vacuuming, and mopping to keep larger Frisco floor plans fresh between deep cleans.",
      },
      {
        id: "deep",
        prompt: "Grease, baseboards, and shower glass piling up?",
        title: "Deep Cleaning",
        summary:
          "Detail-first scrubbing across stovetops, bathroom grout, baseboards, door frames, and up to 5 interior window panes.",
      },
      {
        id: "move",
        prompt: "Closing on a home or finishing a lease?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-home deep reset including closets, cabinet exteriors, and optional oven, fridge, and cabinet interior add-ons.",
      },
      {
        id: "commercial",
        prompt: "Running a Frisco office or short-term rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Dependable office upkeep and crisp guest-ready turnovers scheduled around your calendar.",
      },
    ],
    recurringHeading: "Keep your Frisco home spotless every week or two",
    recurringBody:
      "Schedule weekly, biweekly, or monthly visits with a consistent team—and save 10% when you book 6 or more recurring cleanings.",
    faqs: [
      {
        question: "How is house cleaning priced in Frisco, TX?",
        answer:
          "Your quote is based on your Frisco home's square footage, bedroom and bathroom count, current condition, service type, and any optional extras. Supplies are always included in the range you see, and we confirm your final rate before service.",
      },
      {
        question: "Do I need to provide cleaning supplies or equipment?",
        answer:
          "No. CleanPerfecto brings all standard cleaning supplies and equipment, and supplies are already included in your quote price.",
      },
      {
        question: "Can you clean large two-story Frisco homes or homes with pets?",
        answer:
          "Yes. Our quote form accounts for home size, layout notes, and condition level so we allocate the right time and crew for multi-story homes and pet hair.",
      },
      {
        question: "What if something in my agreed scope is missed?",
        answer:
          "Reach out within 24 hours of your visit. Under our 24-Hour Make-It-Right Promise, we return to address any missed areas included in your agreed cleaning scope.",
      },
    ],
  },
  {
    slug: "lewisville",
    name: "Lewisville",
    state: "TX",
    county: "Denton County",
    region: "Denton County & Lake Lewisville",
    published: true,
    zipCodes: ["75057", "75067", "75077"],
    nearbySlugs: ["the-colony", "coppell", "flower-mound", "highland-village", "carrollton"],
    metaTitle: "House Cleaning in Lewisville, TX | CleanPerfecto",
    metaDescription:
      "Trusted house, deep, move-in/move-out, and recurring cleaning in Lewisville, TX. Upfront quote range, supplies included, and 24-Hour Make-It-Right Promise.",
    heroHeadline: "House Cleaning in Lewisville, TX",
    heroSubheadline:
      "Get your weekends back with thorough residential, apartment, and move-out cleaning across Lewisville—backed by clear upfront pricing.",
    localContextHeading: "Dependable cleaning for Lewisville homes and apartments",
    localContextBody:
      "From established neighborhoods near Old Town Lewisville and Vista Ridge to lake-area homes near Lewisville Lake and apartments along I-35E and Sam Rayburn Tollway, we help Lewisville residents stay ahead of everyday dust, kitchen buildup, and move-out deadlines.",
    neighborhoods: [
      "Old Town Lewisville",
      "Vista Ridge",
      "Castle Hills area",
      "Valley Vista",
      "Timber Creek",
      "Garden Ridge",
      "Highland Lakes area",
      "Hebron corridor",
    ],
    servicesHeading: "Make your Lewisville home a place to unwind",
    servicesIntro:
      "Every home has a different rhythm—whether you want recurring upkeep, a restorative deep clean, or a fast apartment move-out reset.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Need a dependable weekly or biweekly reset?",
        title: "Standard Cleaning",
        summary:
          "Kitchen and bathroom sanitization, dusting, vacuuming, and mopping tailored for regularly maintained Lewisville homes.",
      },
      {
        id: "deep",
        prompt: "Kitchen grease or soap scum building up?",
        title: "Deep Cleaning",
        summary:
          "Intensive detailing for baseboards, trim, switches, cabinet fronts, stove areas, and bathrooms that need extra attention.",
      },
      {
        id: "move",
        prompt: "Moving out of a Lewisville apartment or home?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-property deep clean built for smooth handovers—upgrade with inside fridge, oven, and cabinet cleaning.",
      },
      {
        id: "commercial",
        prompt: "Managing a local business or rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Flexible workplace cleaning and guest-ready turnovers for Lewisville offices, studios, and vacation rentals.",
      },
    ],
    recurringHeading: "Keep a clean Lewisville home, week after week",
    recurringBody:
      "Lock in weekly, biweekly, or monthly service with priority scheduling and 10% savings when you schedule 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Can I book a move-out clean for my Lewisville apartment?",
        answer:
          "Yes. Select Move-In/Move-Out Cleaning for an empty apartment or home. Share your move date, gate or key access details, and any optional interior appliance add-ons when requesting your quote.",
      },
      {
        question: "How much does house cleaning cost in Lewisville?",
        answer:
          "Pricing depends on your property size, condition, service type, extras, and frequency. Enter your Lewisville ZIP in our quote tool to see your upfront estimate range with supplies included.",
      },
      {
        question: "What is the difference between Standard and Deep Cleaning?",
        answer:
          "Standard Cleaning maintains homes that are already cleaned regularly. Deep Cleaning tackles accumulated grease, soap scum, baseboards, door frames, corners, and up to 5 interior window panes.",
      },
      {
        question: "What if something included in my cleaning is missed?",
        answer:
          "Contact us within 24 hours. Under our Make-It-Right Promise, we return to take care of any missed areas included in your agreed scope.",
      },
    ],
  },
  {
    slug: "celina",
    name: "Celina",
    state: "TX",
    county: "Collin & Denton Counties",
    region: "North DFW / 380 Corridor",
    published: true,
    zipCodes: ["75009"],
    nearbySlugs: ["prosper", "aubrey", "frisco", "mckinney", "anna"],
    metaTitle: "House Cleaning in Celina, TX | CleanPerfecto",
    metaDescription:
      "Detail-focused house, deep, move-in, and recurring cleaning in Celina, TX. Ideal for new builds and growing homes. Supplies included and upfront quotes.",
    heroHeadline: "House Cleaning in Celina, TX",
    heroSubheadline:
      "Thorough cleaning for Celina's new-construction homes, family residences, and acreage properties—with supplies included and transparent pricing.",
    localContextHeading: "Made for Celina's fast-growing neighborhoods and new homes",
    localContextBody:
      "Living in Celina often means brand-new finishes alongside active neighborhood construction dust drifting in along Preston Road and Frontier Parkway. From Light Farms and Mustang Lakes to Downtown Celina, CleanPerfecto keeps fine dust off your baseboards, floors, and cabinetry.",
    neighborhoods: [
      "Light Farms",
      "Mustang Lakes",
      "Bluewood",
      "Cambridge Crossing",
      "Sutton Fields",
      "Green Meadows",
      "Downtown Celina",
      "Carter Ranch",
    ],
    servicesHeading: "Cleaning services built for Celina homes",
    servicesIntro:
      "Keep fine construction dust at bay, prep a newly closed home before the movers arrive, or hand off your weekly cleaning checklist.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want your home consistently guest-ready?",
        title: "Standard Cleaning",
        summary:
          "Routine dusting, floor care, and kitchen and bathroom refreshes designed to keep open-concept Celina homes shining.",
      },
      {
        id: "deep",
        prompt: "Fine dust settling on trim, sills, and vents?",
        title: "Deep Cleaning",
        summary:
          "Thorough detailing across baseboards, doors, frames, window ledges, bathrooms, and kitchen buildup.",
      },
      {
        id: "move",
        prompt: "Moving into a newly built Celina home?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Fresh top-to-bottom reset for empty homes before furniture arrives, with optional cabinet and appliance interior cleaning.",
      },
      {
        id: "commercial",
        prompt: "Need reliable commercial or rental upkeep?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Consistent cleaning for Celina offices, storefronts, and short-term rental turnovers.",
      },
    ],
    recurringHeading: "Stay ahead of North Texas dust on a set schedule",
    recurringBody:
      "Choose weekly, biweekly, or monthly recurring visits in Celina and save 10% when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Do you serve Light Farms, Mustang Lakes, and surrounding Celina neighborhoods?",
        answer:
          "Yes. Enter your Celina ZIP code (such as 75009) in our quote form to confirm coverage and see your personalized estimate range.",
      },
      {
        question: "Is Move-In Cleaning good for a newly built home in Celina?",
        answer:
          "Yes—for standard builder-clean homes that just need a fresh residential wipe-down before move-in. If your home still has heavy post-construction debris or paint/plaster residue, note that in your quote so we confirm the right scope.",
      },
      {
        question: "Are cleaning supplies included in Celina quotes?",
        answer:
          "Always. Your quote range includes our crew's cleaning supplies and equipment with no separate supply surcharge.",
      },
      {
        question: "How do recurring discounts work in Celina?",
        answer:
          "When you schedule 6 or more recurring visits (weekly, biweekly, or monthly), you save 10% and keep a steady spot on our calendar.",
      },
    ],
  },
  {
    slug: "prosper",
    name: "Prosper",
    state: "TX",
    county: "Collin & Denton Counties",
    region: "North DFW / 380 Corridor",
    published: true,
    zipCodes: ["75078"],
    nearbySlugs: ["frisco", "celina", "aubrey", "little-elm", "mckinney"],
    metaTitle: "House Cleaning in Prosper, TX | CleanPerfecto",
    metaDescription:
      "High-attention house, deep, move-in/out, and recurring cleaning in Prosper, TX. Upfront pricing, supplies included, and 24-Hour Make-It-Right Promise.",
    heroHeadline: "House Cleaning in Prosper, TX",
    heroSubheadline:
      "Detail-oriented cleaning for spacious Prosper homes—delivering spotless kitchens, crisp bathrooms, and reliable recurring care.",
    localContextHeading: "Thoughtful care for Prosper's spacious homes and finishes",
    localContextBody:
      "Prosper homes in communities like Windsong Ranch, Whitley Place, and Star Trail feature expansive kitchens, tall baseboards, and high-traffic family rooms that take hours to clean right. CleanPerfecto brings a consistent checklist so every room gets real attention.",
    neighborhoods: [
      "Windsong Ranch",
      "Whitley Place",
      "Star Trail",
      "Gentle Creek",
      "Lakes of La Cima",
      "Greenspoint",
      "Artesia",
      "Saddle Creek",
    ],
    servicesHeading: "Residential and commercial cleaning in Prosper",
    servicesIntro:
      "From expansive kitchen islands and master baths to move-in prep, choose the service level that matches your Prosper property.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want your home reset every week or two?",
        title: "Standard Cleaning",
        summary:
          "Complete surface dusting, kitchen and bath sanitization, vacuuming, and mopping across living and sleeping areas.",
      },
      {
        id: "deep",
        prompt: "Ready for a detailed seasonal refresh?",
        title: "Deep Cleaning",
        summary:
          "Hands-on attention to baseboards, trim, door frames, switches, soap scum, kitchen grease, and interior window panes.",
      },
      {
        id: "move",
        prompt: "Preparing a Prosper home for closing or move-in?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Thorough empty-home cleaning covering closets, cabinet exteriors, and optional oven, fridge, and cabinet interiors.",
      },
      {
        id: "commercial",
        prompt: "Operating a Prosper workspace or rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Scheduled cleaning for local offices, studios, and guest-ready short-term rentals.",
      },
    ],
    recurringHeading: "Protect your weekends with recurring Prosper service",
    recurringBody:
      "Enjoy a consistent cleaning cadence—weekly, biweekly, or monthly—and save 10% when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "How does CleanPerfecto handle larger Prosper homes?",
        answer:
          "Our quote form captures your square footage, bedroom and bathroom counts, and condition so we schedule enough time and team members to finish thoroughly without rushing.",
      },
      {
        question: "Do you clean Windsong Ranch, Star Trail, and Whitley Place?",
        answer:
          "Yes. We serve Prosper ZIP 75078 and surrounding Highway 380 communities. Enter your exact ZIP in the quote form to see your estimate range.",
      },
      {
        question: "Can I add inside oven, refrigerator, or cabinet cleaning?",
        answer:
          "Yes. You can customize your quote with optional extras like inside oven, inside refrigerator, and interior cabinets before confirming your booking.",
      },
      {
        question: "What backs up the quality of each visit?",
        answer:
          "Every cleaning is backed by our 24-Hour Make-It-Right Promise. If anything within your agreed scope was missed, tell us within 24 hours and we will return to make it right.",
      },
    ],
  },
  {
    slug: "aubrey",
    name: "Aubrey",
    state: "TX",
    county: "Denton County",
    region: "North DFW / 380 Corridor",
    published: true,
    zipCodes: ["76227"],
    nearbySlugs: ["prosper", "celina", "little-elm", "denton", "cross-roads"],
    metaTitle: "House Cleaning in Aubrey, TX | CleanPerfecto",
    metaDescription:
      "Reliable house, deep, move-out, and recurring cleaning in Aubrey, TX. Serving Savannah, Providence Village, and the 380 corridor with upfront quotes.",
    heroHeadline: "House Cleaning in Aubrey, TX",
    heroSubheadline:
      "Honest, thorough home cleaning across Aubrey and the Highway 380 corridor—with supplies included and no surprise fees.",
    localContextHeading: "Trusted cleaning along the Aubrey and US-380 corridor",
    localContextBody:
      "Between growing master-planned communities like Savannah, Silverado, and Sandbrock Ranch and quieter homes toward Downtown Aubrey, keeping up with red-clay dust, busy kitchens, and family schedules adds up quickly. CleanPerfecto brings dependable, detail-first service right to your door.",
    neighborhoods: [
      "Savannah",
      "Silverado",
      "Sandbrock Ranch",
      "ArrowBrooke",
      "Aspen Meadows",
      "Winn Ridge",
      "Downtown Aubrey",
      "US-380 Corridor",
    ],
    servicesHeading: "Flexible cleaning services for Aubrey households",
    servicesIntro:
      "Pick a one-time deep clean to catch up, a move-out reset, or recurring visits that keep your floors and bathrooms consistently fresh.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Tired of spending Saturday catching up on chores?",
        title: "Standard Cleaning",
        summary:
          "Routine dusting, floor care, trash removal, and bathroom and kitchen upkeep for regularly maintained Aubrey homes.",
      },
      {
        id: "deep",
        prompt: "Need a thorough reset from baseboards to shower doors?",
        title: "Deep Cleaning",
        summary:
          "Deep grease and soap-scum removal, trim and door-frame detailing, corners, and up to 5 interior window panes.",
      },
      {
        id: "move",
        prompt: "Moving into or out of an Aubrey home?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Complete empty-home cleaning with closets, cabinet exteriors, and optional inside appliance detailing.",
      },
      {
        id: "commercial",
        prompt: "Have an office or rental property near 380?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Reliable turnaround and commercial upkeep tailored to your property schedule.",
      },
    ],
    recurringHeading: "Save 10% with recurring cleaning in Aubrey",
    recurringBody:
      "Keep dust and everyday clutter from piling up with weekly, biweekly, or monthly visits—and save 10% when scheduling 6 or more cleanings.",
    faqs: [
      {
        question: "Do you serve Savannah, Silverado, and Sandbrock Ranch in Aubrey?",
        answer:
          "Yes. Aubrey ZIP 76227 is in our verified DFW service area. Enter your ZIP in the quote wizard to view your personalized estimate range.",
      },
      {
        question: "Are cleaning supplies included in the quote?",
        answer:
          "Yes. All standard cleaning supplies and equipment are included in the quote range you see online.",
      },
      {
        question: "Can I book a one-time deep clean without a contract?",
        answer:
          "Absolutely. You can book a single Standard, Deep, or Move-In/Move-Out clean with no recurring commitment required.",
      },
      {
        question: "How does your 24-Hour Make-It-Right Promise work?",
        answer:
          "If any area included in your agreed cleaning scope is missed, let us know within 24 hours and we will return to address it.",
      },
    ],
  },
  {
    slug: "little-elm",
    name: "Little Elm",
    state: "TX",
    county: "Denton County",
    region: "Denton County & Lake Lewisville",
    published: true,
    zipCodes: ["75068"],
    nearbySlugs: ["frisco", "the-colony", "prosper", "aubrey", "oak-point"],
    metaTitle: "House Cleaning in Little Elm, TX | CleanPerfecto",
    metaDescription:
      "Professional house, deep, move-out, and recurring cleaning in Little Elm, TX. Lake-area reliability, upfront pricing, and supplies included.",
    heroHeadline: "House Cleaning in Little Elm, TX",
    heroSubheadline:
      "Spend more time by Lake Lewisville and less time scrubbing—dependable residential and move-out cleaning across Little Elm.",
    localContextHeading: "Easy, dependable cleaning for Little Elm neighborhoods",
    localContextBody:
      "From lakeside homes near Little Elm Park and Paloma Creek to family neighborhoods along Eldorado Parkway and FM 423, Little Elm homes see plenty of foot traffic, pets, and weekend activity. We handle the detailed cleaning so your home feels calm all week.",
    neighborhoods: [
      "Paloma Creek",
      "Union Park",
      "Sunset Pointe",
      "Eldorado Estates",
      "Frisco Hills",
      "Lakefront District",
      "Valencia on the Lake",
      "Stardust Ranch",
    ],
    servicesHeading: "Cleaning services built for Little Elm homes",
    servicesIntro:
      "Whether you are keeping up with a busy family household or preparing a rental for new tenants, we confirm the exact scope up front.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want a reliable weekly or biweekly refresh?",
        title: "Standard Cleaning",
        summary:
          "Thorough dusting, vacuuming, mopping, and kitchen and bath sanitization to keep your home guest-ready.",
      },
      {
        id: "deep",
        prompt: "Bathrooms, baseboards, and kitchen edges need extra work?",
        title: "Deep Cleaning",
        summary:
          "Detail-focused cleaning targeting stubborn buildup, trim, door frames, switches, and interior window panes.",
      },
      {
        id: "move",
        prompt: "Handing over keys or moving into a new Little Elm home?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Full empty-property reset covering closets, cabinet exteriors, and optional fridge, oven, and cabinet interiors.",
      },
      {
        id: "commercial",
        prompt: "Hosting lake-area guests or running a local office?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Crisp vacation-rental turnovers and dependable workspace cleaning around your schedule.",
      },
    ],
    recurringHeading: "Keep your Little Elm home fresh all year",
    recurringBody:
      "Choose weekly, biweekly, or monthly recurring visits and save 10% when you schedule 6 or more cleanings.",
    faqs: [
      {
        question: "Do you clean Paloma Creek, Union Park, and Sunset Pointe?",
        answer:
          "Yes. Little Elm ZIP 75068 is part of our active DFW coverage. Enter your ZIP in our quote tool for an upfront estimate range.",
      },
      {
        question: "Can I customize my Little Elm clean with add-ons?",
        answer:
          "Yes. During your quote you can add optional extras such as inside oven, inside refrigerator, or interior cabinet cleaning.",
      },
      {
        question: "Do I have to be home during the cleaning?",
        answer:
          "No. Many Little Elm customers provide a door code or lockbox instructions when confirming their visit, or you are welcome to be home if you prefer.",
      },
      {
        question: "What happens if something in scope is missed?",
        answer:
          "Contact us within 24 hours and our team will return to take care of any missed areas covered in your agreed cleaning scope.",
      },
    ],
  },
  {
    slug: "plano",
    name: "Plano",
    state: "TX",
    county: "Collin & Denton Counties",
    region: "Collin County",
    published: true,
    zipCodes: ["75023", "75024", "75025", "75074", "75075", "75093"],
    nearbySlugs: ["frisco", "the-colony", "richardson", "carrollton", "allen"],
    metaTitle: "House Cleaning in Plano, TX | CleanPerfecto",
    metaDescription:
      "Trusted house, deep, move-out, and office cleaning in Plano, TX. Transparent quote range, supplies included, and 24-Hour Make-It-Right Promise.",
    heroHeadline: "House Cleaning in Plano, TX",
    heroSubheadline:
      "Professional residential, apartment, and commercial cleaning across West, Central, and East Plano—with clear upfront pricing.",
    localContextHeading: "Tailored cleaning across West, Central, and East Plano",
    localContextBody:
      "From Legacy West residences and Willow Bend estates to established family homes in Deerfield and East Plano, CleanPerfecto adapts to both classic floor plans and modern apartments. You get a clear scope, included supplies, and punctual service.",
    neighborhoods: [
      "Legacy West",
      "Willow Bend",
      "Deerfield",
      "Kings Ridge",
      "Whiffletree",
      "Downtown Plano",
      "Oak Point area",
      "Ridgeview Ranch",
    ],
    servicesHeading: "Plano cleaning services for homes and workplaces",
    servicesIntro:
      "Select routine upkeep, an intensive deep clean, a move-out handover clean, or scheduled commercial service.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Busy corporate schedule along the Legacy corridor?",
        title: "Standard Cleaning",
        summary:
          "Dependable upkeep for kitchens, bathrooms, bedrooms, and high-traffic floors so your home stays effortlessly tidy.",
      },
      {
        id: "deep",
        prompt: "Need detailed attention on trim, tile, and kitchen buildup?",
        title: "Deep Cleaning",
        summary:
          "Comprehensive top-to-bottom detailing covering baseboards, doors, handles, grease, soap scum, and interior window panes.",
      },
      {
        id: "move",
        prompt: "Relocating to or from a Plano home or apartment?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-property deep clean ready for walkthroughs, with optional interior oven, fridge, and cabinet upgrades.",
      },
      {
        id: "commercial",
        prompt: "Managing a Plano office suite or corporate rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Consistent office sanitization and guest-ready rental turnovers built around your business hours.",
      },
    ],
    recurringHeading: "Set your Plano home on an effortless recurring schedule",
    recurringBody:
      "Book weekly, biweekly, or monthly visits with priority scheduling and 10% savings when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Which Plano ZIP codes does CleanPerfecto cover?",
        answer:
          "We cover Plano ZIP codes including 75023, 75024, 75025, 75074, 75075, and 75093. Enter your exact ZIP in Step 1 of our quote form for accurate pricing.",
      },
      {
        question: "Can I book cleaning for a Legacy West apartment or townhome?",
        answer:
          "Yes. We clean apartments, townhomes, and single-family homes across Plano. Just share parking or building-access notes when confirming your booking.",
      },
      {
        question: "Are supplies charged separately?",
        answer:
          "No. Cleaning supplies are always included in the quote range you see.",
      },
      {
        question: "How does your satisfaction guarantee work?",
        answer:
          "Every service is covered by our 24-Hour Make-It-Right Promise—report any missed area in your agreed scope within 24 hours and we will return to fix it.",
      },
    ],
  },
  {
    slug: "fort-worth",
    name: "Fort Worth",
    state: "TX",
    county: "Tarrant & Denton Counties",
    region: "Mid-Cities & Tarrant County",
    published: true,
    zipCodes: ["76102", "76104", "76106", "76131", "76137", "76177", "76179", "76244"],
    nearbySlugs: ["keller", "roanoke", "northlake", "arlington", "euless"],
    metaTitle: "House Cleaning in Fort Worth, TX | CleanPerfecto",
    metaDescription:
      "Reliable house, deep, move-out, and recurring cleaning in Fort Worth, TX. Upfront quote range, supplies included, and 24-Hour Make-It-Right Promise.",
    heroHeadline: "House Cleaning in Fort Worth, TX",
    heroSubheadline:
      "Detail-first residential, deep, and move-out cleaning for Fort Worth households—with clear upfront quotes and dependable recurring options.",
    localContextHeading: "Dependable home cleaning across Fort Worth",
    localContextBody:
      "From Alliance and North Fort Worth communities along I-35W to vibrant neighborhoods near Downtown and the Cultural District, Fort Worth homes span everything from new family subdivisions to character-filled residences. CleanPerfecto brings consistent checklists and honest pricing to every visit.",
    neighborhoods: [
      "Alliance / Heritage",
      "Saginaw & North Fort Worth",
      "Downtown Fort Worth",
      "Cultural District",
      "Fossil Creek",
      "Presidio Village",
      "Near Southside",
      "Keller-border communities",
    ],
    servicesHeading: "Cleaning services available in Fort Worth",
    servicesIntro:
      "Choose a routine maintenance visit, a restorative deep clean, or a thorough empty-home reset—all with supplies included.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want a reliable routine clean every week or two?",
        title: "Standard Cleaning",
        summary:
          "Surface dusting, kitchen and bathroom refresh, vacuuming, and mopping to keep busy Fort Worth homes comfortable.",
      },
      {
        id: "deep",
        prompt: "Ready for detailed attention to buildup and trim?",
        title: "Deep Cleaning",
        summary:
          "Intensive cleaning of kitchen grease, bathroom grout and glass, baseboards, door frames, and up to 5 interior window panes.",
      },
      {
        id: "move",
        prompt: "Moving in or handing back keys in Fort Worth?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-home deep clean covering closets, cabinet exteriors, and optional inside fridge, oven, and cabinet cleaning.",
      },
      {
        id: "commercial",
        prompt: "Running a Fort Worth office or Airbnb?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Consistent workspace upkeep and hospitality-ready turnovers tailored to your schedule.",
      },
    ],
    recurringHeading: "Save 10% on recurring Fort Worth cleanings",
    recurringBody:
      "Keep your home consistently spotless on a weekly, biweekly, or monthly schedule—and save 10% when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Which parts of Fort Worth does CleanPerfecto serve?",
        answer:
          "We serve many Fort Worth ZIP codes—including North Fort Worth, Alliance, Fossil Creek, and central areas. Enter your exact ZIP in Step 1 of our quote form to confirm automatic coverage or request a quick review.",
      },
      {
        question: "How is travel handled for Fort Worth addresses?",
        answer:
          "Your exact ZIP code in Step 1 automatically calculates any applicable travel band so the estimate range you see is transparent up front.",
      },
      {
        question: "Do I need to supply cleaning products?",
        answer:
          "No. Our team arrives with cleaning supplies and equipment included in your quote.",
      },
      {
        question: "What if an area in my agreed scope is missed?",
        answer:
          "Let us know within 24 hours and we will return under our 24-Hour Make-It-Right Promise to address any missed areas in scope.",
      },
    ],
  },
  {
    slug: "the-colony",
    name: "The Colony",
    state: "TX",
    county: "Denton County",
    region: "Denton County & Lake Lewisville",
    published: true,
    zipCodes: ["75056"],
    nearbySlugs: ["lewisville", "frisco", "plano", "little-elm", "carrollton"],
    metaTitle: "House Cleaning in The Colony, TX | CleanPerfecto",
    metaDescription:
      "Local house, deep, move-out, and recurring cleaning in The Colony, TX. Core DFW coverage, upfront pricing, supplies included, and 24-Hour Promise.",
    heroHeadline: "House Cleaning in The Colony, TX",
    heroSubheadline:
      "Prompt, detail-first house and apartment cleaning right here in The Colony—with supplies included and transparent upfront quotes.",
    localContextHeading: "Right in the heart of our core DFW service area",
    localContextBody:
      "From Austin Ranch and Grandscape apartments to family homes in Stewart Peninsula, Tribute, and neighborhoods near Lake Lewisville, The Colony is right in CleanPerfecto's core coverage zone—making recurring visits and quick turnarounds effortless.",
    neighborhoods: [
      "The Tribute",
      "Austin Ranch",
      "Grandscape area",
      "Stewart Peninsula",
      "Cascades",
      "Colony Park",
      "Fairway Ranch",
      "Lake Lewisville shoreline",
    ],
    servicesHeading: "Cleaning services tailored to The Colony",
    servicesIntro:
      "Whether you live in a lakeside two-story home or a modern apartment near SH 121, we bring a clear scope and reliable results.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want your home consistently fresh each week?",
        title: "Standard Cleaning",
        summary:
          "Routine kitchen, bathroom, dusting, vacuuming, and mopping tailored for regularly maintained homes and apartments.",
      },
      {
        id: "deep",
        prompt: "Time for a thorough top-to-bottom reset?",
        title: "Deep Cleaning",
        summary:
          "Extra detail on kitchen grease, shower buildup, baseboards, door frames, switches, and interior window panes.",
      },
      {
        id: "move",
        prompt: "Finishing a lease near Grandscape or Austin Ranch?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-property deep clean designed for smooth landlord inspections, with optional appliance and cabinet interior add-ons.",
      },
      {
        id: "commercial",
        prompt: "Operating a local studio, office, or rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Dependable commercial cleaning and guest-ready turnovers for properties around The Colony.",
      },
    ],
    recurringHeading: "Effortless recurring service in The Colony",
    recurringBody:
      "Set a weekly, biweekly, or monthly rhythm with a consistent crew—and save 10% when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Is there any extra travel charge for The Colony (75056)?",
        answer:
          "No—ZIP 75056 is in CleanPerfecto's core service band with 0% travel fee. Enter your ZIP in our quote tool to see your personalized range.",
      },
      {
        question: "Do you clean apartments in Austin Ranch and near Grandscape?",
        answer:
          "Yes. We regularly clean apartments, townhomes, and single-family homes across The Colony, including move-out cleans.",
      },
      {
        question: "Are cleaning supplies included in the quote?",
        answer:
          "Yes. All standard supplies and equipment are included in the price range shown in your quote.",
      },
      {
        question: "What if something in my agreed cleaning scope is missed?",
        answer:
          "Contact us within 24 hours and we will return under our 24-Hour Make-It-Right Promise to take care of any missed areas in scope.",
      },
    ],
  },
  {
    slug: "irving",
    name: "Irving",
    state: "TX",
    county: "Dallas County",
    region: "Dallas & Inner Suburbs",
    published: true,
    zipCodes: ["75038", "75039", "75060", "75061", "75062", "75063"],
    nearbySlugs: ["coppell", "carrollton", "farmers-branch", "dallas", "euless"],
    metaTitle: "House Cleaning in Irving, TX | CleanPerfecto",
    metaDescription:
      "Professional house, apartment, deep, and move-out cleaning in Irving & Las Colinas, TX. Upfront pricing, supplies included, and 24-Hour Promise.",
    heroHeadline: "House Cleaning in Irving, TX",
    heroSubheadline:
      "Reliable home, condo, and apartment cleaning across Irving, Las Colinas, and Valley Ranch—with supplies included and clear upfront pricing.",
    localContextHeading: "Built for Las Colinas, Valley Ranch, and Irving homes",
    localContextBody:
      "Whether you are in a canal-side condo in Las Colinas, a family home in Valley Ranch or Hackberry Creek, or a classic residence near Heritage District, Irving schedules move fast. CleanPerfecto delivers thorough, punctual cleaning without hidden supply charges.",
    neighborhoods: [
      "Las Colinas",
      "Valley Ranch",
      "Hackberry Creek",
      "University Hills",
      "Heritage District",
      "Cottonwood Valley",
      "Fox Glen",
      "Cypress Waters area",
    ],
    servicesHeading: "Irving cleaning services for every property type",
    servicesIntro:
      "From busy weekday professionals in Las Colinas to move-out turnovers in Valley Ranch, pick the clean that fits your space.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Long workdays and frequent DFW Airport travel?",
        title: "Standard Cleaning",
        summary:
          "Consistent upkeep for kitchens, baths, floors, and surfaces so you always come home to a calm space.",
      },
      {
        id: "deep",
        prompt: "Ready for detailed scrubbing on grout, trim, and appliances?",
        title: "Deep Cleaning",
        summary:
          "Top-to-bottom detailing addressing grease, soap scum, baseboards, doors, switches, and interior window panes.",
      },
      {
        id: "move",
        prompt: "Moving out of a Las Colinas apartment or Irving home?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-unit deep clean built for smooth deposit returns and fresh move-ins, with optional interior appliance extras.",
      },
      {
        id: "commercial",
        prompt: "Managing an Irving office or corporate rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Reliable office cleaning and crisp short-term rental turnovers tailored to your schedule.",
      },
    ],
    recurringHeading: "Keep your Irving home guest-ready on autopilot",
    recurringBody:
      "Schedule weekly, biweekly, or monthly cleanings and save 10% when you book 6 or more recurring visits.",
    faqs: [
      {
        question: "Do you serve Las Colinas and Valley Ranch in Irving?",
        answer:
          "Yes. We cover Irving ZIPs 75038, 75039, 75060, 75061, 75062, and 75063, including Las Colinas, Valley Ranch, and Hackberry Creek.",
      },
      {
        question: "Can you clean high-rise apartments or gated condos in Las Colinas?",
        answer:
          "Yes. Share your building parking, concierge, or key-fob instructions when confirming your appointment so arrival is smooth.",
      },
      {
        question: "Are supplies included in the estimate range?",
        answer:
          "Yes. We bring our own supplies and equipment, and they are always included in the quote range you see.",
      },
      {
        question: "What if I spot a missed area after my clean?",
        answer:
          "Reach out within 24 hours. Under our Make-It-Right Promise, we return to address any missed areas included in your agreed scope.",
      },
    ],
  },
  {
    slug: "coppell",
    name: "Coppell",
    state: "TX",
    county: "Dallas & Denton Counties",
    region: "Dallas & Inner Suburbs",
    published: true,
    zipCodes: ["75019"],
    nearbySlugs: ["lewisville", "irving", "carrollton", "flower-mound", "grapevine"],
    metaTitle: "House Cleaning in Coppell, TX | CleanPerfecto",
    metaDescription:
      "Detail-oriented house, deep, move-out, and recurring cleaning in Coppell, TX. Transparent quote range, supplies included, and 24-Hour Promise.",
    heroHeadline: "House Cleaning in Coppell, TX",
    heroSubheadline:
      "Thorough, dependable house cleaning for Coppell families—combining careful detail work, included supplies, and clear upfront pricing.",
    localContextHeading: "Careful attention for Coppell's well-kept family homes",
    localContextBody:
      "Coppell neighborhoods like Riverchase, Northlake Woodlands, and Westhaven are known for active families, hardwood floors, and well-loved kitchens that deserve careful upkeep. CleanPerfecto brings a consistent checklist so your home stays spotless week after week.",
    neighborhoods: [
      "Riverchase",
      "Northlake Woodlands",
      "Westhaven",
      "Old Town Coppell",
      "Woodridge",
      "Lakewood Estates",
      "Magnolia Park",
      "Cypress Waters border",
    ],
    servicesHeading: "Cleaning services designed for Coppell homes",
    servicesIntro:
      "Choose dependable recurring maintenance, an intensive deep clean, or a complete empty-home move-in/move-out reset.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Juggling school runs, activities, and work?",
        title: "Standard Cleaning",
        summary:
          "Reliable dusting, floor care, and kitchen and bathroom sanitization to keep your Coppell home feeling fresh.",
      },
      {
        id: "deep",
        prompt: "Want baseboards, cabinetry fronts, and baths detailed?",
        title: "Deep Cleaning",
        summary:
          "Thorough removal of kitchen grease, soap scum, trim dust, door marks, and up to 5 interior window panes.",
      },
      {
        id: "move",
        prompt: "Preparing a Coppell home for new owners or move-in?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Detailed empty-property clean including closets, cabinet exteriors, and optional fridge, oven, and cabinet interiors.",
      },
      {
        id: "commercial",
        prompt: "Need cleaning for a Coppell office or rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Consistent workplace upkeep and guest-ready rental turnovers on your schedule.",
      },
    ],
    recurringHeading: "Enjoy recurring Coppell service and save 10%",
    recurringBody:
      "Pick weekly, biweekly, or monthly visits with a consistent team—and save 10% when scheduling 6 or more recurring cleanings.",
    faqs: [
      {
        question: "Do you serve all of Coppell ZIP 75019?",
        answer:
          "Yes. Coppell (75019) is within our active DFW service area. Enter your ZIP in our quote form to view your upfront estimate range.",
      },
      {
        question: "How do I choose between Standard and Deep Cleaning for my first visit?",
        answer:
          "If your home is cleaned routinely and just needs maintenance, Standard Cleaning works well. If it has been a few months or you want baseboards, trim, and buildup tackled, start with a Deep Cleaning.",
      },
      {
        question: "Are cleaning supplies included?",
        answer:
          "Yes. Supplies and equipment are included in your quote range—never tacked on as a surprise fee.",
      },
      {
        question: "What is covered by the 24-Hour Make-It-Right Promise?",
        answer:
          "If anything included in your agreed scope is missed, contact us within 24 hours and we will return to make it right.",
      },
    ],
  },
  {
    slug: "denton",
    name: "Denton",
    state: "TX",
    county: "Denton County",
    region: "Denton County & Lake Lewisville",
    published: true,
    zipCodes: ["76201", "76205", "76207", "76208", "76209", "76210"],
    nearbySlugs: ["corinth", "aubrey", "argyle", "lake-dallas", "little-elm"],
    metaTitle: "House Cleaning in Denton, TX | CleanPerfecto",
    metaDescription:
      "Professional house, apartment, deep, and move-out cleaning in Denton, TX. Clear upfront quote range, supplies included, and 24-Hour Promise.",
    heroHeadline: "House Cleaning in Denton, TX",
    heroSubheadline:
      "Dependable home, apartment, and move-out cleaning across Denton—from Robson Ranch and Southridge to neighborhoods near the Square.",
    localContextHeading: "Thorough cleaning for Denton homes, rentals, and apartments",
    localContextBody:
      "Denton blends historic neighborhoods near the Downtown Square, busy student and faculty rentals around UNT and TWU, and spacious communities like Robson Ranch, Southridge, and Forrestridge. CleanPerfecto delivers honest pricing and meticulous results for every kind of property.",
    neighborhoods: [
      "Robson Ranch",
      "Southridge",
      "Forrestridge",
      "Idiots Hill",
      "Downtown Denton Square",
      "Rayzor Ranch",
      "Unicorn Lake",
      "UNT & TWU corridors",
    ],
    servicesHeading: "Cleaning services tailored to Denton properties",
    servicesIntro:
      "From lease-end apartment turnovers to recurring family home upkeep, we confirm your exact scope and rate before arrival.",
    serviceCards: [
      {
        id: "standard",
        prompt: "Want a dependable routine clean without the hassle?",
        title: "Standard Cleaning",
        summary:
          "Kitchen and bathroom upkeep, dusting, vacuuming, and mopping for regularly maintained Denton homes.",
      },
      {
        id: "deep",
        prompt: "Older home or heavy buildup needing extra elbow grease?",
        title: "Deep Cleaning",
        summary:
          "Detail-first scrubbing for stovetops, bathrooms, baseboards, trim, doors, and up to 5 interior window panes.",
      },
      {
        id: "move",
        prompt: "Turning over a Denton rental or moving into a new place?",
        title: "Move-In / Move-Out Cleaning",
        summary:
          "Empty-home deep clean ideal for lease handovers and fresh move-ins, with optional interior oven, fridge, and cabinet extras.",
      },
      {
        id: "commercial",
        prompt: "Managing a Denton office, studio, or short-term rental?",
        title: "Commercial & Airbnb Cleaning",
        summary:
          "Flexible commercial cleaning and guest-ready rental turnovers around your calendar.",
      },
    ],
    recurringHeading: "Save 10% on recurring Denton cleanings",
    recurringBody:
      "Keep your Denton home consistently fresh with weekly, biweekly, or monthly visits—saving 10% when scheduling 6 or more cleanings.",
    faqs: [
      {
        question: "Which Denton ZIP codes do you serve?",
        answer:
          "We cover Denton ZIP codes 76201, 76205, 76207, 76208, 76209, and 76210. Enter your ZIP in Step 1 of our quote form to view your upfront estimate range.",
      },
      {
        question: "Do you offer lease-end move-out cleaning in Denton?",
        answer:
          "Yes. Choose Move-In/Move-Out Cleaning for an empty apartment or rental home, and add inside oven, fridge, or cabinet interiors if your landlord checklist requires them.",
      },
      {
        question: "Do I need to supply cleaning products?",
        answer:
          "No. Our crew brings all standard cleaning supplies and equipment, already included in your quote price.",
      },
      {
        question: "What if something in my cleaning scope is missed?",
        answer:
          "Let us know within 24 hours. Under our 24-Hour Make-It-Right Promise, we return to address missed areas included in your agreed scope.",
      },
    ],
  },

  // =========================================================================
  // WAVE 2 & 3 DIRECTORY CITIES (40 — listed on /locations with direct Quote CTA)
  // =========================================================================
  { slug: "mckinney", name: "McKinney", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75069", "75070", "75071", "75072"], nearbySlugs: ["frisco", "allen", "prosper", "melissa", "princeton"] },
  { slug: "princeton", name: "Princeton", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75407"], nearbySlugs: ["mckinney", "allen", "melissa", "wylie", "lucas"] },
  { slug: "richardson", name: "Richardson", state: "TX", county: "Dallas & Collin Counties", region: "Collin County", published: false, zipCodes: ["75080", "75081", "75082"], nearbySlugs: ["plano", "garland", "dallas", "addison", "murphy"] },
  { slug: "carrollton", name: "Carrollton", state: "TX", county: "Denton, Dallas & Collin Counties", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75006", "75007", "75010"], nearbySlugs: ["lewisville", "the-colony", "plano", "coppell", "farmers-branch"] },
  { slug: "flower-mound", name: "Flower Mound", state: "TX", county: "Denton & Tarrant Counties", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["75022", "75028"], nearbySlugs: ["lewisville", "highland-village", "coppell", "grapevine", "argyle"] },
  { slug: "highland-village", name: "Highland Village", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["75077"], nearbySlugs: ["lewisville", "flower-mound", "lake-dallas", "corinth", "lantana"] },
  { slug: "allen", name: "Allen", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75002", "75013"], nearbySlugs: ["plano", "mckinney", "frisco", "lucas", "parker"] },
  { slug: "melissa", name: "Melissa", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75454"], nearbySlugs: ["mckinney", "anna", "celina", "princeton", "prosper"] },
  { slug: "anna", name: "Anna", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75409"], nearbySlugs: ["melissa", "celina", "mckinney", "prosper", "princeton"] },
  { slug: "wylie", name: "Wylie", state: "TX", county: "Collin, Dallas & Rockwall Counties", region: "Collin County", published: false, zipCodes: ["75098"], nearbySlugs: ["sachse", "murphy", "lucas", "plano", "garland"] },
  { slug: "sachse", name: "Sachse", state: "TX", county: "Dallas & Collin Counties", region: "Collin County", published: false, zipCodes: ["75048"], nearbySlugs: ["wylie", "murphy", "garland", "rowlett", "richardson"] },
  { slug: "murphy", name: "Murphy", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75094"], nearbySlugs: ["plano", "wylie", "sachse", "parker", "richardson"] },
  { slug: "parker", name: "Parker", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75002", "75094"], nearbySlugs: ["plano", "allen", "murphy", "lucas", "wylie"] },
  { slug: "lucas", name: "Lucas", state: "TX", county: "Collin County", region: "Collin County", published: false, zipCodes: ["75002"], nearbySlugs: ["allen", "parker", "wylie", "mckinney", "princeton"] },
  { slug: "oak-point", name: "Oak Point", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["75068"], nearbySlugs: ["little-elm", "cross-roads", "aubrey", "lake-dallas", "frisco"] },
  { slug: "cross-roads", name: "Cross Roads", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76227"], nearbySlugs: ["aubrey", "oak-point", "krugerville", "little-elm", "denton"] },
  { slug: "krugerville", name: "Krugerville", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76227"], nearbySlugs: ["aubrey", "cross-roads", "pilot-point", "denton", "prosper"] },
  { slug: "pilot-point", name: "Pilot Point", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76258"], nearbySlugs: ["aubrey", "krugerville", "celina", "denton", "cross-roads"] },
  { slug: "argyle", name: "Argyle", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76226"], nearbySlugs: ["denton", "flower-mound", "lantana", "northlake", "roanoke"] },
  { slug: "northlake", name: "Northlake", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76226", "76247"], nearbySlugs: ["argyle", "justin", "roanoke", "flower-mound", "fort-worth"] },
  { slug: "justin", name: "Justin", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76247"], nearbySlugs: ["northlake", "argyle", "roanoke", "denton", "fort-worth"] },
  { slug: "lantana", name: "Lantana", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76226"], nearbySlugs: ["argyle", "flower-mound", "highland-village", "corinth", "denton"] },
  { slug: "dallas", name: "Dallas", state: "TX", county: "Dallas County", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75201", "75204", "75206", "75214", "75219", "75230", "75248", "75252", "75287"], nearbySlugs: ["addison", "richardson", "irving", "farmers-branch", "garland"] },
  { slug: "addison", name: "Addison", state: "TX", county: "Dallas County", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75001"], nearbySlugs: ["carrollton", "farmers-branch", "dallas", "richardson", "plano"] },
  { slug: "farmers-branch", name: "Farmers Branch", state: "TX", county: "Dallas County", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75234", "75244"], nearbySlugs: ["carrollton", "addison", "irving", "coppell", "dallas"] },
  { slug: "garland", name: "Garland", state: "TX", county: "Dallas County", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75040", "75041", "75042", "75043", "75044"], nearbySlugs: ["richardson", "sachse", "rowlett", "dallas", "plano"] },
  { slug: "rowlett", name: "Rowlett", state: "TX", county: "Dallas & Rockwall Counties", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75088", "75089"], nearbySlugs: ["garland", "rockwall", "sachse", "wylie", "dallas"] },
  { slug: "rockwall", name: "Rockwall", state: "TX", county: "Rockwall County", region: "Dallas & Inner Suburbs", published: false, zipCodes: ["75032", "75087"], nearbySlugs: ["rowlett", "garland", "wylie", "sachse", "dallas"] },
  { slug: "grapevine", name: "Grapevine", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76051"], nearbySlugs: ["coppell", "southlake", "colleyville", "flower-mound", "euless"] },
  { slug: "southlake", name: "Southlake", state: "TX", county: "Tarrant & Denton Counties", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76092"], nearbySlugs: ["grapevine", "colleyville", "trophy-club", "keller", "roanoke"] },
  { slug: "colleyville", name: "Colleyville", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76034"], nearbySlugs: ["southlake", "grapevine", "bedford", "hurst", "keller"] },
  { slug: "roanoke", name: "Roanoke", state: "TX", county: "Denton & Tarrant Counties", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76262"], nearbySlugs: ["trophy-club", "keller", "southlake", "northlake", "fort-worth"] },
  { slug: "trophy-club", name: "Trophy Club", state: "TX", county: "Denton & Tarrant Counties", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76262"], nearbySlugs: ["roanoke", "southlake", "flower-mound", "keller", "grapevine"] },
  { slug: "keller", name: "Keller", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76248", "76244"], nearbySlugs: ["southlake", "roanoke", "fort-worth", "colleyville", "trophy-club"] },
  { slug: "arlington", name: "Arlington", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76001", "76002", "76006", "76010", "76011", "76012", "76013", "76017"], nearbySlugs: ["fort-worth", "euless", "bedford", "hurst", "irving"] },
  { slug: "bedford", name: "Bedford", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76021", "76022"], nearbySlugs: ["euless", "hurst", "colleyville", "grapevine", "arlington"] },
  { slug: "euless", name: "Euless", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76039", "76040"], nearbySlugs: ["bedford", "grapevine", "irving", "hurst", "arlington"] },
  { slug: "hurst", name: "Hurst", state: "TX", county: "Tarrant County", region: "Mid-Cities & Tarrant County", published: false, zipCodes: ["76053", "76054"], nearbySlugs: ["bedford", "colleyville", "euless", "fort-worth", "arlington"] },
  { slug: "corinth", name: "Corinth", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["76208", "76210"], nearbySlugs: ["denton", "lake-dallas", "highland-village", "lantana", "lewisville"] },
  { slug: "lake-dallas", name: "Lake Dallas", state: "TX", county: "Denton County", region: "Denton County & Lake Lewisville", published: false, zipCodes: ["75065"], nearbySlugs: ["corinth", "highland-village", "lewisville", "denton", "little-elm"] },
] as const;

const LOCATIONS_BY_SLUG = new Map<string, DfwLocation>(
  DFW_LOCATIONS.map((location) => [location.slug, location])
);

export function getAllLocations(): readonly DfwLocation[] {
  return DFW_LOCATIONS;
}

export function getPublishedLocations(): PublishedLocation[] {
  return DFW_LOCATIONS.filter((loc): loc is PublishedLocation => loc.published);
}

export function getDirectoryOnlyLocations(): DirectoryOnlyLocation[] {
  return DFW_LOCATIONS.filter((loc): loc is DirectoryOnlyLocation => !loc.published);
}

export function getLocationBySlug(slug: string): DfwLocation | undefined {
  return LOCATIONS_BY_SLUG.get(slug.toLowerCase());
}

export function getPublishedLocationBySlug(slug: string): PublishedLocation | undefined {
  const location = getLocationBySlug(slug);
  return location && location.published ? location : undefined;
}

export function getNearbyLocations(location: DfwLocation): DfwLocation[] {
  return location.nearbySlugs
    .map((slug) => LOCATIONS_BY_SLUG.get(slug))
    .filter((entry): entry is DfwLocation => Boolean(entry));
}

export function buildCityQuoteHref(cityName: string): string {
  const params = new URLSearchParams({ city: cityName });
  return `/quote?${params.toString()}`;
}
