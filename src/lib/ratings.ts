/** Used by the chat, the AI judge and the dashboard, so all three always mean the same thing. */
export const ratings = ["happy", "neutral", "not_happy"] as const;
export type Rating = (typeof ratings)[number];
export const ratingLabel: Record<Rating, string> = { happy: "Happy", neutral: "Neutral", not_happy: "Not happy" };
export const ratingFace: Record<Rating, string> = { happy: "😊", neutral: "😐", not_happy: "🙁" };
