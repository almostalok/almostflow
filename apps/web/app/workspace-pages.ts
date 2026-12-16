import type { IconName } from "@almostflow/design-tokens";

type WorkspacePage = {
  label: string;
  href: string;
  icon: IconName;
  keywords?: string;
};

export const workspaceGroups: { label: string; pages: WorkspacePage[] }[] = [
  {
    label: "Plan",
    pages: [
      {
        label: "Today",
        href: "/today",
        icon: "today",
        keywords: "dashboard home",
      },
      {
        label: "Calendar",
        href: "/calendar",
        icon: "calendar",
        keywords: "schedule time blocks",
      },
      {
        label: "Studio",
        href: "/studio",
        icon: "note",
        keywords:
          "create publish content 90 days mission motivation reminders alarm reflection",
      },
      {
        label: "Tasks",
        href: "/tasks",
        icon: "tasks",
        keywords: "projects to do inbox deadlines",
      },
      {
        label: "Plan tomorrow",
        href: "/plan",
        icon: "calendar",
        keywords: "daily nightly plan",
      },
      {
        label: "Habits",
        href: "/habits",
        icon: "habit",
        keywords: "routines check in",
      },
      {
        label: "Focus",
        href: "/focus",
        icon: "timer",
        keywords: "session timer",
      },
      {
        label: "Goals",
        href: "/goals",
        icon: "target",
        keywords: "milestones",
      },
      {
        label: "Insights",
        href: "/insights",
        icon: "chart",
        keywords: "screen time weekly reset",
      },
      {
        label: "Analytics",
        href: "/analytics",
        icon: "chart",
        keywords: "activity trends reports",
      },
    ],
  },
  {
    label: "Notes",
    pages: [
      {
        label: "Notes",
        href: "/notes",
        icon: "note",
        keywords: "write ideas editor",
      },
      {
        label: "Collections",
        href: "/collections",
        icon: "folder",
        keywords: "organize notes",
      },
      {
        label: "Search notes",
        href: "/notes/search",
        icon: "search",
        keywords: "find text",
      },
    ],
  },
  {
    label: "Health",
    pages: [
      {
        label: "Workouts",
        href: "/workouts",
        icon: "activity",
        keywords: "exercise sets training",
      },
      {
        label: "Nutrition",
        href: "/nutrition",
        icon: "food",
        keywords: "meals food calories",
      },
      {
        label: "Health logs",
        href: "/health",
        icon: "pulse",
        keywords: "sleep hydration water",
      },
      {
        label: "Body measurements",
        href: "/health/body",
        icon: "chart",
        keywords: "weight body metrics",
      },
    ],
  },
  {
    label: "Communication and tools",
    pages: [
      {
        label: "Communications",
        href: "/communications",
        icon: "mail",
        keywords: "gmail inbox",
      },
      {
        label: "Email drafts",
        href: "/communications/drafts",
        icon: "note",
        keywords: "draft mail",
      },
      {
        label: "Follow-up reminders",
        href: "/communications/follow-ups",
        icon: "timer",
        keywords: "follow up email",
      },
      {
        label: "Copilot",
        href: "/copilot",
        icon: "more",
        keywords: "assistant chat",
      },
      {
        label: "Plan proposals",
        href: "/copilot/proposals",
        icon: "calendar",
        keywords: "assistant review approve",
      },
      {
        label: "Account",
        href: "/",
        icon: "account",
        keywords: "settings preferences profile devices",
      },
    ],
  },
];
