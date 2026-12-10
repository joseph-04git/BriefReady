export interface ExampleRequestPreset {
  id: string;
  label: string;
  text: string;
}

export const EXAMPLE_CLIENT_REQUESTS: ExampleRequestPreset[] = [
  {
    id: "saas-portal",
    label: "Client Portal & Booking App",
    text: `Hey! Looking for someone to build us a modern web portal for our fitness studio. Right now clients book classes over Instagram DMs and WhatsApp and it's getting super messy. We want something clean and fast where members can see our schedule, book spots, and pay online. Our coaches should also be able to manage their classes easily and see who is coming. Ideally it connects with whatever we already use for newsletters and looks great on phones. Need it pretty soon if possible so we can launch before the new season starts—let me know what you think!`,
  },
  {
    id: "ecommerce-redesign",
    label: "B2B Wholesale Redesign",
    text: `Hi, we sell specialty coffee beans to cafes and want to redo our website. The current one feels outdated and wholesale buyers complain it's hard to reorder. We need a smoother ordering flow, custom pricing for repeat buyers, and a simple dashboard where our team can track orders. Maybe an AI recommendation thing too if that's not too expensive. We already have a logo and some product photos, just need the whole thing built reliably.`,
  },
  {
    id: "internal-tool",
    label: "Agency Operations Dashboard",
    text: `We're a 12-person marketing agency drowning in spreadsheets. We want an internal app to track client campaigns, store deliverables, and send clients a clean weekly status link without giving them full access to our internal notes. It should support notifications, file uploads, and exportable reports. Budget is flexible for the right partner—just want it solid and easy to maintain.`,
  },
];
