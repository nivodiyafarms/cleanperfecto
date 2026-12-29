import type { ReactNode, SVGProps } from "react";
import type { AdminNavIconId } from "@/lib/admin/nav-items";
import type { CustomerNavIconId } from "@/lib/customer-portal/nav-items";

type IconProps = SVGProps<SVGSVGElement>;

function OutlineIcon({ children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
      {...props}
    >
      {children}
    </svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </OutlineIcon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </OutlineIcon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M6 9l6 6 6-6" />
    </OutlineIcon>
  );
}

export function SignOutIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M10 6H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h4" />
      <path d="M14 16l4-4-4-4" />
      <path d="M18 12H9" />
    </OutlineIcon>
  );
}

function ScheduleIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M8 3.5v3M16 3.5v3M3.5 10h17" />
    </OutlineIcon>
  );
}

function RequestsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M8 7h11M8 12h11M8 17h7" />
      <path d="M5 7h.01M5 12h.01M5 17h.01" />
    </OutlineIcon>
  );
}

function QuotesIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M7 4h10a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2z" />
      <path d="M9 9h6M9 13h4" />
    </OutlineIcon>
  );
}

function AgreedQuotesIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M7 4h10a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2z" />
      <path d="M9 12l2 2 4-4" />
    </OutlineIcon>
  );
}

function PackagesIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
    </OutlineIcon>
  );
}

function CleanersIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
    </OutlineIcon>
  );
}

function AvailabilityIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 8v4.5l3 1.5" />
    </OutlineIcon>
  );
}

function GoogleReviewsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M12 4.5l1.9 3.85 4.25.62-3.07 2.99.73 4.24L12 14.9l-3.81 2.3.73-4.24-3.07-2.99 4.25-.62L12 4.5z" />
    </OutlineIcon>
  );
}

function ReferralsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <circle cx="8" cy="9" r="2.5" />
      <circle cx="16" cy="9" r="2.5" />
      <path d="M4.5 18a3.5 3.5 0 0 1 7 0M12.5 18a3.5 3.5 0 0 1 7 0" />
    </OutlineIcon>
  );
}

function HomeIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M4 11.5L12 5l8 6.5" />
      <path d="M7 10.5V19h10v-8.5" />
    </OutlineIcon>
  );
}

function CleaningsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M8 3.5v3M16 3.5v3M3.5 10h17M9 14h6" />
    </OutlineIcon>
  );
}

function PackageIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
    </OutlineIcon>
  );
}

function PaymentsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 10h18M7 14h3" />
    </OutlineIcon>
  );
}

function InvoicesIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M7 4h10a1 1 0 0 1 1 1v15l-2.5-1.5L13 20l-2.5-1.5L8 20l-2.5-1.5L3 20V5a1 1 0 0 1 1-1h3z" />
      <path d="M8 9h8M8 13h5" />
    </OutlineIcon>
  );
}

function ReceiptsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M7 3h10v18l-2-1.25L13 21l-2-1.25L9 21l-2-1.25L5 21V3h2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </OutlineIcon>
  );
}

function ConsentIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M8 4h8a2 2 0 0 1 2 2v14H6V6a2 2 0 0 1 2-2z" />
      <path d="M9 11l2 2 4-4" />
    </OutlineIcon>
  );
}

export function ProfileIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
    </OutlineIcon>
  );
}

function RewardsIcon(props: IconProps) {
  return (
    <OutlineIcon {...props}>
      <path d="M8 8h8v3a4 4 0 0 1-8 0V8z" />
      <path d="M8 8V6a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2M16 8V6a2 2 0 0 0-2-2h0a2 2 0 0 0-2 2" />
      <path d="M9 15v5M15 15v5M8 20h8" />
    </OutlineIcon>
  );
}

const ADMIN_ICONS: Record<AdminNavIconId, (props: IconProps) => ReactNode> = {
  schedule: ScheduleIcon,
  requests: RequestsIcon,
  quotes: QuotesIcon,
  "agreed-quotes": AgreedQuotesIcon,
  packages: PackagesIcon,
  cleaners: CleanersIcon,
  availability: AvailabilityIcon,
  "google-reviews": GoogleReviewsIcon,
  referrals: ReferralsIcon,
  "sign-out": SignOutIcon,
};

const CUSTOMER_ICONS: Record<CustomerNavIconId, (props: IconProps) => ReactNode> = {
  home: HomeIcon,
  cleanings: CleaningsIcon,
  package: PackageIcon,
  payments: PaymentsIcon,
  invoices: InvoicesIcon,
  receipts: ReceiptsIcon,
  consent: ConsentIcon,
  profile: ProfileIcon,
  rewards: RewardsIcon,
  "sign-out": SignOutIcon,
};

export function AdminNavIcon({ id }: { id: AdminNavIconId }) {
  const Icon = ADMIN_ICONS[id];
  return <Icon />;
}

export function CustomerNavIcon({ id }: { id: CustomerNavIconId }) {
  const Icon = CUSTOMER_ICONS[id];
  return <Icon />;
}
