import { readFileSync } from "node:fs";

const read = (name: string) => readFileSync(new URL("../../QFFIdentity/prompts/" + name + ".md", import.meta.url), "utf8").trim();
const classification = () => read("classification");
export const readBuddyPrompt = () => read("buddy").replace("{{classification}}", () => classification());

export const readOrganizerPrompt = () => read("profile-organizer").replace("{{classification}}", () => classification());
