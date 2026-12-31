/** Shared by the form in the browser and the check on the server. */
export const interests = ["AI FDE Accelerator", "AI FDE Accelerator with Placement Support", "Personalised AI Mentorship", "FDE Talent Hunt", "Something else"] as const;
export const KEEP_DAYS = 90;
export type SavedEnquiry = { interest: string; savedAt: string };
